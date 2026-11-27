// Brand colours as hex, for places that can't read the web's CSS variables
// (native app, web manifest). The web theme in apps/web/app/globals.css defines
// the same palette in oklch; change both together.
export const brand = {
  primary: "#2f6b3f",
  primaryForeground: "#f8f6ef",
  background: "#f8f6ef",
  card: "#ffffff",
  foreground: "#1d2a21",
  muted: "#6b7a6f",
  border: "#e4e0d2",
  accent: "#e8c766",
  destructive: "#c0392b",
  darkBackground: "#16201a",
} as const;
