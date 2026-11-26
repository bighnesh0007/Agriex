import mongoose, { Schema } from "mongoose";

// The field (a mapped plot of land) is the unit everything else attaches to:
// advice, roadmaps, soil and weather data are all keyed by field + season.
const fieldSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    boundary: {
      type: { type: String, enum: ["Polygon"], required: true },
      coordinates: { type: [[[Number]]], required: true },
    },
    areaHa: Number,
    currentCrop: { type: String, trim: true, maxlength: 60 },
  },
  { _id: true },
);

const farmSchema = new Schema(
  {
    ownerId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    location: {
      type: { type: String, enum: ["Point"], required: true },
      coordinates: { type: [Number], required: true }, // [lng, lat]
    },
    fields: { type: [fieldSchema], default: [] },
  },
  { timestamps: true },
);
farmSchema.index({ location: "2dsphere" });
farmSchema.index({ "fields.boundary": "2dsphere" }, { sparse: true });

export const Farm = mongoose.model("Farm", farmSchema);
