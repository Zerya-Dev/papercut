import { test, type Player, type Context } from "mpt"

/** Heard, shown and done to others since the last call. */
const watch = (player: Player) => {
  const kinds = ["sound", "particles", "entity", "inventory"] as const
  let seen = player.saw(...kinds).length
  return () => {
    const all = player.saw(...kinds)
    const fresh = all.slice(seen).filter((probe) => !(probe.kind === "entity" && probe.change === "move"))
    seen = all.length
    return fresh.map(({ tick, ...told }) => JSON.stringify(told))
  }
}
/** Alice at the middle looking east, a pig two blocks ahead, others around it. */
async function arena({ scene, player, step }: Pick<Context, "scene" | "player" | "step">, item: string, pigs = ["1.5 2 -0.5", "1.5 2 0.5", "1.5 2 -1.5"]) {
  await scene.floor("stone", { size: 9, y: 1 })
  if (item !== "air") await player.command(`item replace entity @s weapon.mainhand with ${item}`)
  await player.command("gamemode survival")
  await player.moveTo("-0.5 2 -0.5", { yaw: -90, pitch: 20, ground: true })
  let seed = 1
  for (const pos of pigs) await scene.spawn("pig", pos, "{NoAI:1b}", { seed: String(seed++) })
  await step(25)
}

for (const [sword, hand] of [["a wooden sword", "wooden_sword"], ["an iron sword", "iron_sword"], ["a netherite sword", "netherite_sword"]] as const) {
  test(`sweep: ${sword} hits the pigs beside the one that is struck`, async ({ scene, player, step, check }) => {
    await arena({ scene, player, step }, hand)
    const seen = watch(player)
    await player.attack("pig")
    await step(3)
    check("seen", seen())
  })
}

test("sweep: an axe does not", async ({ scene, player, step, check }) => {
  await arena({ scene, player, step }, "iron_axe")
  const seen = watch(player)
  await player.attack("pig")
  await step(3)
  check("seen", seen())
})

for (const rest of [10, 11]) {
  test(`sweep: a sword rested for ${rest} ticks`, async ({ scene, player, step, check }) => {
    await arena({ scene, player, step }, "wooden_sword")
    await player.swing()
    await step(rest)
    const seen = watch(player)
    await player.attack("pig")
    await step(3)
    check("seen", seen())
  })
}

test("sweep: not while sprinting", async ({ scene, player, step, check }) => {
  await arena({ scene, player, step }, "iron_sword")
  await player.sprint()
  await step(2)
  const seen = watch(player)
  await player.attack("pig")
  await step(3)
  check("seen", seen())
})

test("sweep: not in a fall, which makes a critical blow, and not in a jump up", async ({ scene, player, step, check }) => {
  await arena({ scene, player, step }, "iron_sword")
  const seen = watch(player)
  await player.moveTo("-0.5 2.4 -0.5", { ground: false })
  await step(1)
  await player.attack("pig")
  await step(3)
  check("rising", seen())
  await step(20)
  seen()
  await player.moveTo("-0.5 2.2 -0.5", { ground: false })
  await player.attack("pig#2")
  await step(3)
  check("falling", seen())
})

for (const [pace, far] of [["slow", "-0.3"], ["at the limit", "-0.25"], ["fast", "-0.1"]] as const) {
  test(`sweep: moving ${pace} in the tick of the blow`, async ({ scene, player, step, check }) => {
    await arena({ scene, player, step }, "iron_sword")
    const seen = watch(player)
    await player.moveTo(`${far} 2 -0.5`, { ground: true })
    await player.attack("pig")
    await step(3)
    check("seen", seen())
  })
}

test("sweep: how far beside the struck one it reaches", async ({ scene, player, step, check }) => {
  await arena({ scene, player, step }, "iron_sword", ["1 2 -0.5", "1 2 1.39", "1 2 -2.41", "2.89 2 -0.5", "-2.9 2 -0.5", "1 3.14 -0.5", "1 3.16 -0.5"])
  const seen = watch(player)
  await player.attack("pig")
  await step(3)
  check("seen", seen())
})

test("sweep: three blocks from the one who strikes and no more", async ({ scene, player, step, check }) => {
  await arena({ scene, player, step }, "iron_sword", ["2 2 -0.5", "2 2 1", "2 2 -2.2", "2 3.1 -0.5", "3 2 0.5"])
  const seen = watch(player)
  await player.attack("pig")
  await step(3)
  check("seen", seen())
})

test("sweep: sweeping edge raises what the others take", async ({ scene, player, step, check }) => {
  await arena({ scene, player, step }, "iron_sword[enchantments={sweeping_edge:3}]")
  const seen = watch(player)
  await player.attack("pig")
  await step(3)
  check("III", seen())
})

test("sweep: sharpness and fire aspect reach the others", async ({ scene, player, step, check }) => {
  await arena({ scene, player, step }, "iron_sword[enchantments={sharpness:5,fire_aspect:2,knockback:2}]")
  const seen = watch(player)
  await player.attack("pig")
  await step(3)
  check("seen", seen())
})

test("sweep: a struck one that takes nothing sweeps nothing", async ({ scene, player, step, check }) => {
  await arena({ scene, player, step }, "iron_sword", [])
  await scene.spawn("pig", "1.5 2 -0.5", "{NoAI:1b,Invulnerable:1b}", { seed: "1" })
  await scene.spawn("pig", "1.5 2 0.5", "{NoAI:1b}", { seed: "2" })
  await step(5)
  const seen = watch(player)
  await player.attack("pig")
  await step(3)
  check("seen", seen())
})

test("sweep: from a struck boat too", async ({ scene, player, step, check }) => {
  await arena({ scene, player, step }, "wooden_sword", [])
  await scene.spawn("oak_boat", "1.5 2 -0.5")
  await scene.spawn("pig", "1.5 2 1", "{NoAI:1b}", { seed: "2" })
  await step(5)
  const seen = watch(player)
  await player.attack("oak_boat")
  await step(3)
  check("seen", seen())
})

test("sweep: the wear is that of one blow, and a sword that breaks still sweeps", async ({ scene, player, step, check }) => {
  await arena({ scene, player, step }, "wooden_sword[damage=58]")
  const seen = watch(player)
  await player.attack("pig")
  await step(3)
  check("seen", seen())
})

test("sweep: team mates, marker stands, boats and items are left alone, a stand is struck", async ({ scene, player, step, check }) => {
  await arena({ scene, player, step }, "iron_sword", [])
  await player.command("team add t")
  await player.command("team join t Tester")
  await scene.spawn("pig", "1.5 2 -0.5", "{NoAI:1b}", { seed: "1" })
  await scene.spawn("pig", "1.5 2 0.5", '{NoAI:1b,CustomName:"Mate"}', { seed: "2" })
  await scene.spawn("armor_stand", "1.5 2 -1.5")
  await scene.spawn("armor_stand", "2.3 2 -0.5", "{Marker:1b}")
  await scene.spawn("oak_boat", "0 2 -1.7")
  await scene.spawn("item", "1.5 2 -0.9", '{Item:{id:"stone"},PickupDelay:999}', { seed: "3" })
  await player.command("team join t @e[type=pig,name=Mate]")
  await step(5)
  const seen = watch(player)
  await player.attack("pig")
  await step(3)
  check("seen", seen())
})
