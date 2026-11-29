import { defineConfig } from "vitest/config";
import path from "node:path";
export default defineConfig({ test: { include: ["tests/**/*.test.ts"] }, resolve: { alias: { "@": path.resolve("."), "server-only": path.resolve("tests/empty.ts") } } });
