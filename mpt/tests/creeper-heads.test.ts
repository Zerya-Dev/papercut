import { type Context, test } from "mpt"
import { field } from "./data/creeper.ts"
import { CANNOT_WALK, night } from "./data/mobs.ts"

const PLACES = ["5.5 1 0.5", "4.5 1 2.5", "2.5 1 0.5"]

/** What appears, what it holds and who dies, in the order in which the player is told. */
const told = ({ player }: Context) =>
  player.saw("entity").flatMap((probe) => {
    if (probe.change === "appear") return probe.type === "item" || probe.type === "experience_orb" ? [`${probe.tick} ${probe.entity} appears`] : []
    if (probe.change === "equip") return [`${probe.tick} ${probe.entity} ${probe.item}`]
    if (probe.change === "event" || probe.change === "disappear") return [`${probe.tick} ${probe.entity} ${probe.change === "event" ? probe.event : "disappears"}`]
    return []
  })

interface Blast {
  victims: readonly string[]
  data?: string
  rule?: string
  /** What a victim is born with besides little health, so that one blow of the explosion kills it. */
  health?: number
}

/** A creeper with a Fuse of 1 at 4.5 among mobs that the explosion kills. */
async function blast(context: Context, { victims, data = ",powered:1b", rule, health = 1 }: Blast): Promise<void> {
  const { scene, player, step, check, server } = context
  await field(context)
  await night(context)
  if (rule) await player.command(`gamerule ${rule}`)
  await player.moveTo("-7.5 1 0.5", { yaw: -90, pitch: 0, ground: true })
  for (const [index, victim] of victims.entries()) await scene.spawn(victim, PLACES[index]!, `{NoAI:1b,Health:${health}f}`, { seed: "2" })
  await step(3)
  await server.worldRandom("31")
  await scene.spawn("creeper", "4.5 1 0.5", `{${CANNOT_WALK},ignited:1b,Fuse:1s${data}}`, { seed: "1" })
  await step(3)
  check("told", told(context))
  check("the source after", await server.worldRandom())
}

for (const victim of ["zombie", "skeleton", "wither_skeleton", "creeper", "cow", "husk"]) {
  test(`creeper: charged, it kills a ${victim}`, (context) => blast(context, { victims: [victim] }))
}

for (const victims of [["cow", "zombie"], ["zombie", "cow"], ["zombie", "skeleton"], ["zombie", "zombie", "zombie"]]) {
  test(`creeper: charged, it kills ${victims.join(", then ")}`, (context) => blast(context, { victims }))
}

test("creeper: not charged, it kills a zombie", (context) => blast(context, { victims: ["zombie"], data: "" }))

test("creeper: charged with mob_drops off, it kills a zombie", (context) => blast(context, { victims: ["zombie"], rule: "mob_drops false" }))
