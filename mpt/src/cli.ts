#!/usr/bin/env node
import { enableCompileCache } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"

// Without it, every process of a run spends most of its start on removing types.
process.env.NODE_COMPILE_CACHE ??= join(tmpdir(), "node-compile-cache")
enableCompileCache(process.env.NODE_COMPILE_CACHE)
await import("./main.ts")
