import { test } from "mpt"

test("entity: mob spawn, teleport, equipment change and death", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  // In the sun the zombie's helmet would wear down by chance.
  await scene.place({ "-3 3 0": "stone" })
  const cow = await scene.spawn("cow", "2.5 1 0.5", "{NoAI:1b}")
  const zombie = await scene.spawn("zombie", "-2.5 1 0.5", '{NoAI:1b,equipment:{head:{id:"iron_helmet"}}}')
  await step(1)
  check("both", player.entities())
  await player.command("execute as @e[type=cow] at @s run tp @s ~ ~ ~2")
  await player.command("item replace entity @e[type=zombie] weapon.mainhand with iron_sword")
  await step(5)
  check("the cow has moved", player.entity(cow))
  check("the zombie has a sword", player.entity(zombie)?.equipment)
  await player.command("kill @e[type=cow]")
  await step(25)
  check("what happened to the cow", player.saw("entity").filter((probe) => probe.entity === cow))
  check("the cow is gone", player.entities("cow"))
})

test("entity: item picked up by a survival player", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 11 })
  await player.command("gamemode survival")
  await player.moveTo("-3.5 1 0.5")
  await scene.spawn("item", "3.5 1 0.5", '{Item:{id:"diamond",count:3},PickupDelay:0}')
  await step(10)
  check("on the floor", player.entities("item"))
  check("nothing yet", player.inventory)
  await player.moveTo("2.5 1 0.5")
  await step(3)
  check("picked up", player.inventory)
  check("the item", player.saw("entity").filter((probe) => probe.entity === "item"))
})

test("entity: sand falls as a falling block", async ({ scene, player, step, check }) => {
  await scene.place({ "0 0 0": "stone", "0 3 0": "dirt", "0 4 0": "sand" })
  await player.break("0 3 0")
  await step(20)
  check("the falling block", player.saw("entity").filter((probe) => probe.entity === "falling_block"))
  check("where it ended", [player.block("0 1 0"), player.block("0 4 0")])
})

test("entity: cow fed with wheat, another one attacked", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5")
  await player.give("wheat", 3)
  const fed = await scene.spawn("cow", "2.5 1 0.5", "{NoAI:1b}")
  const hit = await scene.spawn("cow", "0.5 1 2.5", "{NoAI:1b}")
  await step(1)
  await player.interact(fed)
  await step(1)
  check("wheat left", player.inventory)
  check("the first cow", player.saw("entity").filter((probe) => probe.entity === fed && probe.change === "event"))
  await player.attack(hit)
  await step(1)
  check("the second cow", player.saw("entity").filter((probe) => probe.entity === hit && probe.change === "hurt"))
})

test("entity: zombie, ticks until it hits a survival player", { repeat: 20 }, async ({ scene, player, step, until, check }) => {
  await scene.floor("stone", { size: 30 })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5")
  await step(1)
  await scene.spawn("zombie", "10.5 1 0.5", '{equipment:{head:{id:"iron_helmet"}}}')
  check("ticks until it hits", await until(() => player.wasHurt, { max: 1200 }))
})

test("entity: the client learns how mobs look", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 15 })
  const kinds = {
    sheep: "{Color:14b,Sheared:1b}",
    slime: "{Size:2}",
    cat: '{variant:"red",Sitting:1b,Owner:[I;1,2,3,4]}',
    horse: "{Variant:1026}",
    fox: '{Type:"snow"}',
    villager: '{VillagerData:{type:"desert",profession:"librarian",level:3}}',
  }
  let x = -5.5
  for (const [kind, data] of Object.entries(kinds)) await scene.spawn(kind, `${(x += 2)} 1 0.5`, data.replace("{", "{NoAI:1b,"))
  await step(1)
  check("their looks", player.saw("entity").filter((probe) => probe.change === "state" && probe.entity in kinds))
  await player.command("data merge entity @e[type=sheep,limit=1] {Sheared:0b}")
  await step(1)
  check("the wool is back", player.saw("entity").filter((probe) => probe.change === "state" && probe.entity === "sheep").at(-1))
})
