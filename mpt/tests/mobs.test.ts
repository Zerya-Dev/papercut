import { type Context, test } from "mpt"
import { about, CANNOT_WALK, fields, type Kind, night, one, told } from "./data/mobs.ts"

const ANIMAL = ["Age", "ForcedAge", "AgeLocked", "InLove"]
const MOB = ["LeftHanded", "CanPickUpLoot", "PersistenceRequired"]

interface Sort {
  fields: string[]
  set: string
  baby: string
  /** The heights of a baby and of an adult. */
  heights: [number, number]
}

const KINDS: Record<Kind, Sort> = {
  sheep: {
    fields: [...ANIMAL, "Color", "Sheared"],
    set: "Color:14b,Sheared:1b,Age:6000,ForcedAge:40,AgeLocked:1b,InLove:600",
    baby: "Age:-24000",
    heights: [0.65, 1.3],
  },
  chicken: {
    fields: [...ANIMAL, "variant", "sound_variant", "IsChickenJockey"],
    set: 'variant:"cold",sound_variant:"picky",EggLayTime:5000,IsChickenJockey:1b,Age:6000,ForcedAge:40,InLove:600',
    baby: "Age:-24000",
    heights: [0.4, 0.7],
  },
  pig: {
    fields: [...ANIMAL, "variant", "sound_variant", "item_based_steering", "equipment"],
    set: 'variant:"warm",sound_variant:"big",equipment:{saddle:{id:"saddle"}},Age:6000,ForcedAge:40,InLove:600',
    baby: "Age:-24000",
    heights: [0.45, 0.9],
  },
  zombie: {
    fields: ["IsBaby", "CanBreakDoors", "InWaterTime", "DrownedConversionTime", "FreezingTime", "FrostbiteConversionTime"],
    set: "CanBreakDoors:1b,InWaterTime:100,DrownedConversionTime:-1,LeftHanded:1b,CanPickUpLoot:1b,PersistenceRequired:1b",
    baby: "IsBaby:1b",
    heights: [0.98, 1.95],
  },
}

/** A box that starts just above or below the head of a mob that stands on the floor of the scene. */
const reaches = (kind: Kind, height: number) => `execute if entity @e[type=${kind},x=2.5,y=${+(65 + height).toFixed(2)},z=0.5,dx=0,dy=0,dz=0]`

async function appear(context: Context, kind: Kind, data: string, names: string[]): Promise<void> {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  await night(context)
  const mob = await scene.spawn(kind, "2.5 1 0.5", `{NoAI:1b,Rotation:[90f,0f]${data && `,${data}`}}`)
  await step(1)
  check("seen", player.entity(mob))
  check("entity data", player.saw("entity").flatMap(({ tick, kind, change, entity, ...data }: any) => (change === "state" && entity === mob ? [data] : [])))
  const [baby, adult] = KINDS[kind].heights
  check("how high it reaches", await told(context, [baby - 0.01, baby + 0.01, adult - 0.01, adult + 0.01].map((height) => reaches(kind, height))))
  check("its data", await fields(context, kind, names))
}

for (const [kind, sort] of Object.entries(KINDS) as [Kind, Sort][]) {
  const names = [...sort.fields, ...MOB]
  test(`${kind}: appears as an adult`, (context) => appear(context, kind, "", names))
  test(`${kind}: appears as a baby`, (context) => appear(context, kind, sort.baby, names))
  test(`${kind}: appears with its fields set`, (context) =>
    appear(context, kind, sort.set, kind === "chicken" ? [...names, "EggLayTime"] : names))
}

/** Without data only this is not chance. A zombie may be a baby, so its speed and size are left out. */
const SUMMONED: Record<Kind, { attributes: string[]; fields: string[] }> = {
  sheep: { attributes: ["max_health", "movement_speed"], fields: ["Health", "Sheared", "Age", "InLove"] },
  chicken: { attributes: ["max_health", "movement_speed"], fields: ["Health", "variant", "Age", "InLove"] },
  pig: { attributes: ["max_health", "movement_speed"], fields: ["Health", "variant", "Age", "InLove"] },
  zombie: { attributes: ["max_health", "attack_damage", "armor"], fields: ["Health", "InWaterTime", "DrownedConversionTime"] },
}

for (const [kind, asked] of Object.entries(SUMMONED) as [Kind, (typeof SUMMONED)[Kind]][]) {
  test(`${kind}: is summoned without data`, async (context) => {
    const { scene, player, check } = context
    await scene.floor("stone", { size: 9 })
    await night(context)
    await player.command(`summon ${kind} 2.5 65 0.5`)
    check("its attributes", await told(context, asked.attributes.map((name) => `attribute ${one(kind)} ${name} get`)))
    check("its data", await fields(context, kind, asked.fields))
  })
}

// The cow has this scene in cow.test.ts.
for (const [kind, ticks] of [["chicken", 140], ["sheep", 50], ["pig", 50], ["zombie", 50]] as const) {
  test(`${kind}: falls ten blocks`, async (context) => {
    const { scene, player, step, check } = context
    await scene.floor("stone", { size: 9 })
    await night(context)
    await player.moveTo("-0.5 5 -0.5")
    const mob = await scene.spawn(kind, "2.5 11 2.5", `{${CANNOT_WALK}}`)
    await step(ticks)
    check("the fall", about(player, mob))
  })
}

/** What the egg says beyond this is chance: the colour of a sheep, and whether a zombie is a baby. */
const EGGS: Record<Kind, string> = {
  sheep: "Color:5b",
  chicken: "",
  pig: "",
  zombie: "IsBaby:0b",
}

for (const [kind, more] of Object.entries(EGGS) as [Kind, string][]) {
  test(`${kind}: a spawn egg on a block`, async (context) => {
    const { scene, player, step, check } = context
    await scene.floor("stone", { size: 9 })
    await night(context)
    await player.command("gamemode survival")
    await player.moveTo("0.5 1 0.5")
    await player.give(`${kind}_spawn_egg[entity_data={id:"${kind}",NoAI:1b${more && `,${more}`}}]`, 2)
    await player.use("2 0 0")
    await step(2)
    check("eggs left", Object.values(player.inventory).map((item) => item.replace(/\[.*\]/, "")))
    // A zombie that was born a baby and then made an adult is told to be one, another is not told anything.
    check("the mob", player.entities(kind).map(({ pos, baby = false, variant, health }) => ({ pos, baby, variant, health })))
  })
}

const PARENTS: Record<Kind, string> = {
  sheep: "Color:14b,Sheared:1b",
  chicken: 'variant:"cold"',
  pig: 'variant:"warm"',
  zombie: "",
}

for (const [kind, data] of Object.entries(PARENTS) as [Kind, string][]) {
  test(`${kind}: a spawn egg on one makes a baby`, async (context) => {
    const { scene, player, step, server, check } = context
    await scene.floor("stone", { size: 9 })
    await night(context)
    await player.command("gamemode survival")
    await player.moveTo("0.5 1 0.5")
    await player.give(`${kind}_spawn_egg`, 2)
    const parent = await scene.spawn(kind, "2.5 1 0.5", `{NoAI:1b${data && `,${data}`}}`)
    await step(1)
    await player.interact(parent)
    await step(1)
    check("eggs left", player.inventory)
    check("both", (await server.entities(kind)).map(({ pos, yaw, growth, love }) => ({ pos, yaw, growth, love })))
    const { baby, variant, health } = player.entity(`${kind}#2`)!
    check("the baby", { baby, variant, health })
  })
}
