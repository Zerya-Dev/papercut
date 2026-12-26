import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

// The tests start hundreds of processes, whatever the shell says about the cache.
process.env.NODE_COMPILE_CACHE = fileURLToPath(new URL("node_modules/.cache/node", import.meta.url))
delete process.env.NODE_DISABLE_COMPILE_CACHE

export default defineConfig({
  // The limits are for tests that hang. Many of them start a dozen processes, which takes minutes on a busy machine.
  test: { include: ["src/**/*.test.ts", "flint/**/*.test.ts"], testTimeout: 300_000, hookTimeout: 300_000, maxConcurrency: 4 },
})
