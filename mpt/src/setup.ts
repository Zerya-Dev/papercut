import { chosenEngines, findEngine, prepare } from "./engines.ts"

export default async function setup(): Promise<void> {
  if (process.env.MPT_COLLECT || process.env.MPT_PREPARED) return
  for (const engine of chosenEngines()) await prepare(findEngine(engine))
}
