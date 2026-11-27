import { defineConfig } from "vitest/config";
export default defineConfig({ resolve: { conditions: ["development"] }, test: { testTimeout: 15000, fileParallelism: false } });
