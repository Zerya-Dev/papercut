import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"
import { workersFor } from "./src/workers.ts"

const SOURCES = new RegExp(`^(file://)?${RegExp.escape(fileURLToPath(new URL("src/", import.meta.url)))}`)

export default defineConfig({
  resolve: { alias: { "mpt/saved": fileURLToPath(new URL("src/saved/index.ts", import.meta.url)), mpt: fileURLToPath(new URL("src/index.ts", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: [fileURLToPath(new URL("src/setup.ts", import.meta.url))],
    setupFiles: [fileURLToPath(new URL("src/setup-worker.ts", import.meta.url))],
    server: { deps: { external: [SOURCES] } },
    pool: "forks",
    // Files share the worker, and with it the warm server.
    isolate: false,
    maxWorkers: workersFor(Infinity),
  },
})
