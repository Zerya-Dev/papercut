import { messageOf } from "../failure.ts"
import { say } from "./build.ts"
import { become, buildDriver, buildPlayer, buildVanilla, generator, player, vanilla } from "./programs.ts"
import { benchProxy, checkProxy, proxy, testProxy } from "./proxy.ts"

const USAGE =
  "usage: mpt/java/run vanilla <folder> | player | generator | build [player] | build-vanilla | proxy <command> | proxy-check [folder] | proxy-test | proxy-bench <capture>"

async function main([name, ...rest]: string[]): Promise<number> {
  const [argument] = rest
  if (name === "proxy") return proxy(rest)
  if (name === "proxy-check" && rest.length < 2) return checkProxy(argument)
  if (name === "proxy-test" && !rest.length) return testProxy()
  if (name === "proxy-bench" && argument && rest.length === 1) return benchProxy(argument)
  if (name === "vanilla" && argument && rest.length === 1) return become(await vanilla(argument), argument)
  if (name === "player" && !rest.length) return become(await player())
  if (name === "generator" && !rest.length) return become(await generator())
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
