import { startViewer } from "./start.ts"

const viewer = await startViewer({ runs: process.argv[2] ?? ".mpt" })
console.log(`Scene viewer: ${viewer.url}`)
