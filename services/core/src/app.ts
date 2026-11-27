import { errorHandler, type Logger, requestId, requireAuth, STREAMS, type Verify } from "@agriex/node-common";
import express, { type Express } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Farm } from "./models.js";
import { enqueue } from "./outbox.js";

const lng = z.number().min(-180).max(180);
const lat = z.number().min(-90).max(90);
const position = z.tuple([lng, lat]);
// A GeoJSON ring must close on itself; Mongo rejects it otherwise with a less helpful error.
const ring = z
  .array(position)
  .min(4)
  .refine((r) => r[0]![0] === r.at(-1)![0] && r[0]![1] === r.at(-1)![1], "ring must start and end at the same point");

const createFarmBody = z.object({
  name: z.string().trim().min(1).max(80),
  location: z.object({ lng, lat }),
  fields: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        boundary: z.array(ring).length(1),
        currentCrop: z.string().trim().max(60).optional(),
      }),
    )
    .max(50)
    .default([]),
});

/**
 * What other services may know about a farm: ids, owner, and one point per field.
 * The centroid is the vertex average — close enough for a weather grid cell, and it
 * keeps field boundaries private to core.
 */
export function farmEvent(farm: InstanceType<typeof Farm>) {
  return {
    farmId: farm._id.toString(),
    ownerId: farm.ownerId,
    fields: farm.fields.map((f) => {
      const ring = (f.boundary!.coordinates as unknown as number[][][])[0]!.slice(0, -1);
      // 6 decimals ≈ 10 cm: far finer than any weather grid, and avoids float noise.
      const avg = (i: number) => Math.round((ring.reduce((s, p) => s + p[i]!, 0) / ring.length) * 1e6) / 1e6;
      return { fieldId: f._id!.toString(), name: f.name, crop: f.currentCrop ?? null, centroid: { lng: avg(0), lat: avg(1) } };
    }),
  };
}

export function createApp(deps: { verify: Verify; log: Logger }): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(requestId(), express.json({ limit: "256kb" }));
  app.get("/health", (_req, res) => res.json({ ok: true, service: "core" }));

  const r = express.Router();
  r.use(requireAuth(deps.verify));

  r.get("/farms", async (req, res) => {
    const farms = await Farm.find({ ownerId: req.principal!.userId }).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ farms });
  });

  r.post("/farms", async (req, res) => {
    const body = createFarmBody.parse(req.body);
    // Built field by field from validated input; ownerId only ever comes from the token.
    const doc = {
      ownerId: req.principal!.userId,
      name: body.name,
      location: { type: "Point", coordinates: [body.location.lng, body.location.lat] },
      fields: body.fields.map((f) => ({ name: f.name, currentCrop: f.currentCrop, boundary: { type: "Polygon", coordinates: f.boundary } })),
    };
    // The farm and its event commit together, or neither does.
    const session = await mongoose.startSession();
    let farm;
    try {
      await session.withTransaction(async () => {
        [farm] = await Farm.create([doc], { session });
        await enqueue(session, STREAMS.farms, "farm.upserted", farmEvent(farm!));
      });
    } finally {
      await session.endSession();
    }
    res.status(201).json({ farm });
  });

  app.use("/", r);
  app.use(errorHandler(deps.log));
  return app;
}
