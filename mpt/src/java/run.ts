import { messageOf } from "../failure.ts"
import { say } from "./build.ts"
import { become, buildDriver, buildPlayer, buildVanilla, player, vanilla } from "./programs.ts"

const USAGE = "usage: mpt/java/run vanilla <folder> | player | build [player] | build-vanilla"

async function main([name, ...rest]: string[]): Promise<number> {
  const [argument] = rest
  if (name === "vanilla" && argument && rest.length === 1) return become(await vanilla(argument), argument)
  if (name === "player" && !rest.length) return become(await player())
  if (name === "build-vanilla" && !rest.length) {
    await buildVanilla()
  } else if (name === "build" && !rest.length) {
    await buildDriver()
  } else if (name !== "build" || argument !== "player" || rest.length > 1) {
    throw new Error(USAGE)
  }
  await buildPlayer()
  return 0
}

try {
  process.exitCode = await main(process.argv.slice(2))
} catch (error) {
  say(`error: ${messageOf(error)}`)
  process.exitCode = 1
}
