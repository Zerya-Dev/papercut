import { chosenEngines, findEngine, prepare } from "./engines.ts"

export default async function setup(): Promise<void> {
  if (process.env.MPT_COLLECT) return
  for (const engine of chosenEngines()) await prepare(findEngine(engine))
}
