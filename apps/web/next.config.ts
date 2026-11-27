import type { NextConfig } from "next";

// One .env at the repo root configures the whole stack, this app included.
try {
  process.loadEnvFile("../../.env");
} catch {
  // Fine in CI/production, where env comes from the platform.
}

const gateway = process.env.GATEWAY_URL ?? "http://127.0.0.1:4000";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  transpilePackages: ["@agriex/shared"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // The browser only ever talks to this origin; /api/* is proxied to the gateway.
  // Same-origin means httpOnly cookies just work and there is no CORS surface.
  // Filesystem routes (app/api/auth/session) win over this rewrite.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${gateway}/api/:path*` }];
  },
};

export default nextConfig;
