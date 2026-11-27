import { brand } from "@agriex/shared";
import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Agriex",
    short_name: "Agriex",
    description: "Field-level advice, roadmaps and data for farmers.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: brand.background,
    theme_color: brand.primary,
    icons: [{ src: "/favicon.ico", sizes: "any", type: "image/x-icon" }],
  };
}
