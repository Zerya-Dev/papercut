import { defineConfig } from "vitest/config"

export default defineConfig({
  // The limits are for tests that hang. Many of them start a dozen processes, which takes minutes on a busy machine.
  test: { include: ["src/**/*.test.ts", "flint/**/*.test.ts"], testTimeout: 300_000, hookTimeout: 300_000, maxConcurrency: 4 },
})
