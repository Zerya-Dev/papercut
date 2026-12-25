import { watch } from "./watchdog.ts"

// Loading a test file can hang as well, so this starts before the file.
watch()
