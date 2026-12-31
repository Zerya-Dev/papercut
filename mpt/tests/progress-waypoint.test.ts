import { test, type Player } from "mpt"

/** What this player has been told since the last call. */
const watch = (player: Player) => {
  let seen = player.saw("waypoint").length
  return () => {
    const all = player.saw("waypoint")
    const fresh = all.slice(seen).map(({ kind, ...told }) => told)
    seen = all.length
    return fresh
  }
}
const all = (player: Player) => player.saw("waypoint").map(({ kind, ...told }) => told)
const two = { players: ["Alice", "Bob"] as const }

test("waypoint: two players are told of each other", two, async ({ players: { Alice, Bob }, step, check }) => {
  await step(3)
  check("Alice", all(Alice))
  check("Bob", all(Bob))
})

test("waypoint: a step to another block is told, a step inside one is not", two, async ({ players: { Alice, Bob }, step, check }) => {
  await step(3)
  const bob = watch(Bob)
  const alice = watch(Alice)
  for (const place of ["-0.2 2 -0.5", "0.2 2 -0.5", "0.2 2 0.5", "1.2 3 0.5", "1.2 3.99 0.5", "1.2 4 0.5"]) {
    await Alice.moveTo(place)
    await step(1)
    check(place, bob())
  }
  check("Alice", alice())
})

test("waypoint: a jump of more than one block is told anew", two, async ({ players: { Alice, Bob }, step, check }) => {
  await step(3)
  const bob = watch(Bob)
  const alice = watch(Alice)
  for (const place of ["0.5 66 -0.5", "1.5 67 -0.5", "3.5 67 -0.5"]) {
    await Alice.command(`tp @s ${place}`)
    await step(2)
    check(place, bob())
  }
  check("Alice", alice())
})

test("waypoint: sneaking hides and standing shows again", two, async ({ players: { Alice, Bob }, scene, step, check }) => {
  await scene.floor("stone", { size: 15, y: 1 })
  await Alice.fly(false)
  await step(3)
  const bob = watch(Bob)
  const alice = watch(Alice)
  await Alice.sneak()
  await step(3)
  check("sneaking", bob())
  check("Alice still sees", alice())
  await Alice.command("tp @s 3.5 66 0.5")
  await Bob.command("tp @s 5.5 66 0.5")
  await step(3)
  check("moved while sneaking", bob())
  check("Alice, Bob moved", alice())
  await Alice.sneak(false)
  await step(3)
  check("standing", bob())
})

test("waypoint: who sneaks in the air while flying stays", two, async ({ players: { Alice, Bob }, scene, step, check }) => {
  await scene.floor("stone", { size: 15, y: 1 })
  await Alice.fly()
  await step(3)
  const bob = watch(Bob)
  await Alice.sneak()
  await step(3)
  check("flying and sneaking", bob())
  await Alice.fly(false)
  await step(3)
  check("landed out of flight", bob())
  await Alice.fly()
  await step(3)
  check("flying again", bob())
})

test("waypoint: a spectator is hidden with the next move and still sees", two, async ({ players: { Alice, Bob }, step, check }) => {
  await step(3)
  const bob = watch(Bob)
  const alice = watch(Alice)
  await Alice.command("gamemode spectator")
  await step(3)
  check("Bob", bob())
  check("Alice", alice())
  await Alice.command("tp @s 0.5 66 0.5")
  await step(3)
  check("Bob, it moved", bob())
  await Bob.command("tp @s 5.5 66 0.5")
  await step(3)
  check("Alice, Bob moved", alice())
  await Alice.command("gamemode creative")
  await step(3)
  check("Bob, back but still", bob())
  await Alice.command("tp @s 1.5 66 0.5")
  await step(3)
  check("Bob, back and moved", bob())
})

test("waypoint: far away only the chunk, very far only the angle", two, async ({ players: { Alice, Bob }, step, check }) => {
  await step(3)
  const bob = watch(Bob)
  for (const place of ["40.5 66 0.5", "41.5 66 0.5", "56.5 66 0.5", "72.5 66 0.5", "200.5 66 0.5", "340.5 66 0.5", "340.5 66 2.5", "340.5 66 10.5", "-0.5 66 400.5", "300.5 66 0.5", "3.5 66 0.5"]) {
    await Alice.command(`tp @s ${place}`)
    await step(2)
    check(place, bob())
  }
})

test("waypoint: who walks away one block at a time stays exact", two, async ({ players: { Alice, Bob }, step, check }) => {
  await Alice.command("tp @s 30.5 66 -0.5")
  await step(3)
  const bob = watch(Bob)
  for (let x = 31; x <= 66; x++) {
    await Alice.moveTo(`${x - 1}.5 2 -1.5`)
    await step(1)
  }
  check("walked", bob())
})

test("waypoint: the angle follows also the one who looks", two, async ({ players: { Alice, Bob }, step, check }) => {
  await Alice.command("tp @s 600.5 66 0.5")
  await step(3)
  const bob = watch(Bob)
  for (const place of ["-0.5 66 2.5", "-0.5 66 5.5", "-0.5 66 8.5", "-0.5 200 8.5", "-0.5 66 -50.5"]) {
    await Bob.command(`tp @s ${place}`)
    await step(2)
    check(place, bob())
  }
  for (const place of ["600.5 66 600.5", "0.5 66 600.5", "-600.5 66 600.5", "-600.5 66 0.5", "-600.5 66 -600.5", "0.5 66 -600.5"]) {
    await Alice.command(`tp @s ${place}`)
    await step(2)
    check(`Alice at ${place}`, bob())
  }
})

test("waypoint: the ranges cut it off at their length", two, async ({ players: { Alice, Bob }, step, check }) => {
  await Alice.command("tp Alice 4.5 66 -0.5")
  await Alice.command("tp Bob -0.5 66 -0.5")
  await step(3)
  const bob = watch(Bob)
  const at = async (label: string, command: string) => {
    await Alice.command(command)
    await step(2)
    check(label, bob())
  }
  await at("sent 5", "attribute Alice waypoint_transmit_range base set 5")
  await at("sent more than the distance", "attribute Alice waypoint_transmit_range base set 5.01")
  await at("received 5", "attribute Bob waypoint_receive_range base set 5")
  await at("received more", "attribute Bob waypoint_receive_range base set 6")
  await at("sent 0", "attribute Alice waypoint_transmit_range base set 0")
  await at("sent again", "attribute Alice waypoint_transmit_range base reset")
  await at("sent set to what it is", "attribute Alice waypoint_transmit_range base set 100")
  await at("sent changed, still enough", "attribute Alice waypoint_transmit_range base set 200")
  await at("received 0", "attribute Bob waypoint_receive_range base set 0")
  await at("received again", "attribute Bob waypoint_receive_range base reset")
})

test("waypoint: the game rule drops all and brings them back", two, async ({ players: { Alice, Bob }, step, check }) => {
  await step(3)
  const bob = watch(Bob)
  const alice = watch(Alice)
  await Alice.command("gamerule locator_bar false")
  await step(3)
  check("Bob, off", bob())
  check("Alice, off", alice())
  await Alice.command("tp @s 3.5 66 0.5")
  await step(2)
  check("Bob, moved", bob())
  await Alice.command("gamerule locator_bar false")
  await step(2)
  check("Bob, off again", bob())
  await Alice.command("gamerule locator_bar true")
  await step(3)
  check("Bob, on", bob())
  check("Alice, on", alice())
})

test("waypoint: a carved pumpkin or a head on the head hides", two, async ({ players: { Alice, Bob }, step, check }) => {
  await step(3)
  const bob = watch(Bob)
  for (const item of ["carved_pumpkin", "air", "skeleton_skull", "zombie_head", "pumpkin", "air", "player_head", "iron_helmet"]) {
    await Alice.command(`item replace entity @s armor.head with ${item}`)
    await step(3)
    check(item, bob())
  }
  for (const item of ["wither_skeleton_skull", "creeper_head", "piglin_head", "dragon_head"]) {
    await Alice.command("item replace entity @s armor.head with air")
    await step(3)
    bob()
    await Alice.command(`item replace entity @s armor.head with ${item}`)
    await step(3)
    check(item, bob())
  }
  await Alice.command("item replace entity @s armor.head with air")
  await step(3)
  bob()
  await Alice.command("item replace entity @s weapon.offhand with carved_pumpkin")
  await step(3)
  check("in the other hand", bob())
})

test("waypoint: one who leaves is dropped, who joins is told", two, async ({ players: { Alice, Bob }, step, check }) => {
  await step(3)
  const bob = watch(Bob)
  const before = all(Alice).length
  await Alice.leave()
  await step(3)
  check("left", bob())
  await Alice.join()
  await step(3)
  check("joined", bob())
  check("Alice", all(Alice).slice(before))
})

test("waypoint: in another dimension nobody is told", { ...two, dimensions: true }, async ({ players: { Alice, Bob }, step, check }) => {
  await step(3)
  const bob = watch(Bob)
  const alice = watch(Alice)
  await Alice.command("execute in the_nether run tp @s 0.5 80 0.5")
  await step(5)
  check("Bob, gone", bob())
  check("Alice, gone", alice())
  await Bob.command("execute in the_nether run tp @s 3.5 80 0.5")
  await step(5)
  check("Bob, followed", bob())
  check("Alice, followed", alice())
})

test("waypoint: death drops it and the respawn brings it back", two, async ({ players: { Alice, Bob }, scene, step, check }) => {
  await scene.floor("stone", { size: 15, y: 1 })
  await Alice.command("gamemode survival Alice")
  await step(3)
  const bob = watch(Bob)
  const alice = watch(Alice)
  await Alice.command("kill @s")
  await step(25)
  check("Bob, died", bob())
  check("Alice, died", alice())
  await Alice.respawn()
  await step(5)
  check("Bob, back", bob())
  check("Alice, back", alice())
})

test("waypoint: the colour of a team and of the command", two, async ({ players: { Alice, Bob }, step, check }) => {
  await step(3)
  const bob = watch(Bob)
  const at = async (label: string, command: string) => {
    await Alice.command(command)
    await step(2)
    check(label, bob())
  }
  await at("team", "team add t")
  await at("joined, no colour", "team join t Alice")
  await at("red", "team modify t color red")
  await at("black", "team modify t color black")
  await at("another team setting", "team modify t friendlyFire false")
  await at("own colour", "waypoint modify Alice color blue")
  await at("own hex", "waypoint modify Alice color hex 123456")
  await at("style", "waypoint modify Alice style set bowtie")
  await at("colour reset", "waypoint modify Alice color reset")
  await at("style reset", "waypoint modify Alice style reset")
  await at("left", "team leave Alice")
})

test("waypoint: a mob with the attribute is shown too", async ({ player, scene, step, check }) => {
  await scene.floor("stone", { size: 15, y: 1 })
  await player.command("summon pig 2.5 66 2.5 {NoAI:1b}")
  await step(3)
  const told = watch(player)
  check("usual", all(player))
  await player.command("attribute @e[type=pig,limit=1] waypoint_transmit_range base set 100")
  await step(3)
  check("with a range", told())
  await player.command("tp @e[type=pig] 3.5 66 2.5")
  await step(2)
  check("moved", told())
  await player.command("tp @e[type=pig] 4.5 66 2.5")
  await step(2)
  check("moved a block", told())
  await player.command("waypoint modify @e[type=pig,limit=1] color yellow")
  await step(2)
  check("coloured", told())
  await player.command("waypoint list")
  await step(2)
  check("listed", player.messageKeys())
  await player.command("kill @e[type=pig]")
  await step(1)
  check("killed, at once", told())
  await step(25)
  check("killed, gone", told())
})

test("waypoint: who joins sees neither a sneaking nor a spectating one", two, async ({ players: { Alice, Bob }, scene, step, check }) => {
  await scene.floor("stone", { size: 15, y: 1 })
  await Alice.fly(false)
  await Alice.sneak()
  await step(3)
  let before = all(Bob).length
  await Bob.leave()
  await step(3)
  await Bob.join()
  await step(3)
  check("sneaking", all(Bob).slice(before))
  await Alice.sneak(false)
  await Alice.command("gamemode spectator")
  await step(3)
  before = all(Bob).length
  await Bob.leave()
  await step(3)
  await Bob.join()
  await step(3)
  check("spectating", all(Bob).slice(before))
})

test("waypoint: less than half a degree is not told", two, async ({ players: { Alice, Bob }, step, check }) => {
  await Bob.command("tp @s 0.5 66 0.5")
  await Alice.command("tp @s 0.5 66 -999.5")
  await step(3)
  const bob = watch(Bob)
  for (const x of ["8.5", "9.2", "17.5", "18.5"]) {
    await Alice.command(`tp @s ${x} 66 -999.5`)
    await step(2)
    check(x, bob())
  }
})

test("waypoint: an invisible one is dropped", two, async ({ players: { Alice, Bob }, step, check }) => {
  await step(3)
  const bob = watch(Bob)
  await Alice.command("effect give @s invisibility")
  await step(3)
  check("invisible", bob())
  await Alice.command("tp @s 1.5 66 0.5")
  await step(3)
  check("moved", bob())
})
