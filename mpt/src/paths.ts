import { join } from "node:path"
import { fileURLToPath } from "node:url"

export const PACKAGE = fileURLToPath(new URL("..", import.meta.url))
export const DEFAULT_TESTS = join(PACKAGE, "tests")
