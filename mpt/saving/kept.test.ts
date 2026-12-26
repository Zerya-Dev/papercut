import { type Context, test } from "mpt"
import { get, linesOf, SavedWorld } from "mpt/saved"

/** These tests begin and end in the files, because a player does not see everything that a server has to keep. */
const inFile = (world: SavedWorld, file: string, only: RegExp): Record<string, string> =>
  Object.fromEntries(linesOf(world.read(file)).filter(([path]) => only.test(path)))

const playerFile = (world: SavedWorld): string => world.files("players/data/*.dat")[0]!

const ITEMS = [
  "diamond_pickaxe[damage=100]",
  `diamond_sword[damage=12,enchantments={sharpness:3,unbreaking:2},custom_name={text:"Blade",italic:false},!attribute_modifiers]`,
  `shulker_box[container=[{slot:0,item:{id:"apple",count:3}},{slot:26,item:{id:"stone",count:64}}]]`,
  `bundle[bundle_contents=[{id:"dirt",count:5}]]`,
  `potion[potion_contents={potion:"swiftness"}]`,
  `written_book[written_book_content={title:"T",author:"A",pages:["one","two"]}]`,
  `player_head[profile={name:"Somebody"}]`,
  `stone[custom_data={mine:{numbers:[1,2],text:"x"}},lore=["a",{text:"b",color:"red"}],max_stack_size=16]`,
]

test("item: components go through restarts, clicks and splits", { timeout: 60_000 }, async (context) => {
  const { scene, player, server, step, check } = context
  await scene.floor("stone", { size: 5, y: -1 })
  await scene.place({ "2 0 0": "chest" })
  for (const [slot, item] of ITEMS.entries()) await player.give(item, item.startsWith("stone") ? 9 : 1, { slot: `hotbar.${slot}` })
  await scene.spawn("item", "-1.5 0 0.5", `{Item:{id:diamond_axe,components:{damage:5,custom_name:"Lies"}},PickupDelay:32767,Age:-32768,UUID:[I;7,7,7,1]}`)
  await step(1)
  await server.restart()
  await player.join()
  await step(1)
  const chest = await player.open("2 0 0")
  // A shift click moves each stack into the chest, but for the last one, of which a right click puts one down.
  for (let slot = 0; slot < ITEMS.length - 1; slot++) {
    await chest.click(`hotbar.${slot}`, { input: "quick_move" })
    await step(1)
  }
  await chest.click(`hotbar.${ITEMS.length - 1}`)
  await step(1)
  await chest.click(20, { button: 1 })
  await step(1)
  await chest.click("hotbar.0")
  await step(1)
  check("chest", chest)
  await chest.close()
  await step(1)
  await server.restart()
  await player.join()
  await step(1)
  await server.stop()
  const world = new SavedWorld(server.world)
  check("in the player's file", inFile(world, playerFile(world), /^Inventory/))
  check("in the chest", Object.fromEntries(linesOf(world.chunk(0, 0)!).filter(([path]) => path.includes(".Items."))))
  check("on the ground", Object.fromEntries(linesOf(world.chunk(-1, 0, "entities")!).filter(([path]) => path.includes("Item"))))
})

test("item: components in the hotbar and on the ground go through restarts", { timeout: 60_000 }, async ({ scene, player, server, step, check }) => {
  await scene.floor("stone", { size: 5, y: -1 })
  for (const [slot, item] of ITEMS.entries()) await player.give(item, item.startsWith("stone") ? 9 : 1, { slot: `hotbar.${slot}` })
  await scene.spawn("item", "-1.5 0 0.5", `{Item:{id:diamond_axe,components:{damage:5,custom_name:"Lies"}},PickupDelay:32767,Age:-32768}`)
  await step(1)
  for (const time of ["first", "second"]) {
    await server.restart()
    await player.join()
    await step(1)
    check(`seen after the ${time} restart`, player.inventory)
  }
  await server.stop()
  const world = new SavedWorld(server.world)
  check("in the player's file", inFile(world, playerFile(world), /^Inventory/))
  // Without its random UUID, which linesOf puts before it.
  check("on the ground", Object.fromEntries(linesOf(world.chunk(-1, 0, "entities")!).filter(([path]) => path.includes(".Item.")).map(([path, value]) => [path.slice(path.indexOf("Item")), value])))
})

async function ride({ scene, player, server, step }: Context): Promise<void> {
  await scene.floor("stone", { size: 7, y: -1 })
  const boat = await scene.spawn("oak_boat", "2.5 0 0.5", "{UUID:[I;7,7,7,1],Passengers:[{id:pig,NoAI:1b,UUID:[I;7,7,7,2]}]}")
  for (const command of ["effect give @s speed infinite 2 true", "effect give @s night_vision infinite", "experience add @s 1234 points", "spawnpoint @s 3 70 3 45 10"]) await player.command(command)
  await player.give("diamond", 5, { slot: "enderchest.13" })
  await player.give("bread", 5)
  await step(2)
  await player.interact(boat)
  await step(3)
  await server.restart()
  await player.join()
  await step(3)
  await server.restart()
}

test("player: a rider keeps the boat, the pig and what they have", { timeout: 60_000 }, async (context) => {
  const { player, server, step, check } = context
  await ride(context)
  await player.join()
  await step(3)
  check("seen", player.entities().map(({ type }) => type).sort())
  await server.stop()
  const world = new SavedWorld(server.world)
  // Vanilla writes them in any order.
  world.change(playerFile(world), (data) => get(data, "active_effects", "list").sort((a, b) => get(a, "id", "text").localeCompare(get(b, "id", "text"))))
  check("in the player's file", inFile(world, playerFile(world), /^(RootVehicle|active_effects|EnderItems|Inventory|Xp(Level|P|Total)|respawn|abilities|Dimension)/))
})
