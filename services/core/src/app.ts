import { errorHandler, type Logger, requestId, requireAuth, type Verify } from "@agriex/node-common";
import express, { type Express } from "express";
import { z } from "zod";
import { Farm } from "./models.js";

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
    const farm = await Farm.create({
      ownerId: req.principal!.userId,
      name: body.name,
      location: { type: "Point", coordinates: [body.location.lng, body.location.lat] },
      fields: body.fields.map((f) => ({ name: f.name, currentCrop: f.currentCrop, boundary: { type: "Polygon", coordinates: f.boundary } })),
    });
    res.status(201).json({ farm });
  });

  app.use("/", r);
  app.use(errorHandler(deps.log));
  return app;
}
