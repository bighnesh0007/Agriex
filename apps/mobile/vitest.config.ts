import { defineConfig } from "vitest/config";
// Only the platform-free logic in src/lib is tested in Node; screens need a device.
export default defineConfig({ test: { include: ["src/lib/**/*.test.ts"] } });
