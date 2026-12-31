import { type Context, test } from "mpt"
import { linesOf, SavedWorld } from "mpt/saved"

const STILL = "attributes:[{id:movement_speed,base:0}]"

/** The saved fields of everything in the chunk around 4 1 0. */
const inFile = ({ server }: Context) =>
  linesOf(new SavedWorld(server.world).chunk(0, 0, "entities")!)
    .filter(([path]) => /powered|Fuse|ExplosionRadius|ignited|swell/i.test(path))
    .map(([path, value]) => `${path.slice(path.lastIndexOf(".") + 1)} ${value}`)
    .sort()

async function swelling({ server, step, check }: Context, name: string, ticks: number): Promise<void> {
  const seen: string[] = []
  for (let tick = 1; tick <= ticks; tick++) {
    await step(1)
    seen.push(`${tick} ${(await server.entities("creeper")).map((one) => one.swell).join() || "gone"}`)
  }
  check(name, seen)
}

for (const [name, data] of [
  ["lit", `{${STILL},ignited:1b,Fuse:40s}`],
] as const) {
  test(`creeper: ${name}, saved and loaded half way`, { timeout: 60_000 }, async (context) => {
    const { scene, player, server, step, check } = context
    await scene.floor("obsidian", { size: 9 })
    await player.moveTo("-2.5 1 0.5", { yaw: -90, pitch: 0, ground: true })
    await scene.spawn("creeper", "4.5 1 0.5", data, { seed: "1" })
    await swelling(context, "before", 12)
    await server.stop()
    check("in the file", inFile(context))
    await server.start()
    await player.join()
    // It comes with its chunk, which takes its own time.
    for (let waited = 0; waited < 100 && (await server.entities("creeper")).length === 0; waited++) await step(1)
    await swelling(context, "after", 42)
    check("primed", player.saw("sound").filter(({ sound }) => sound.includes("primed")).length)
  })
}
