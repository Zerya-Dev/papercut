import { test } from "mpt"
import { SavedWorld } from "mpt/saved"

test("player: the file says how they stand", async ({ scene, player, server, step, check }) => {
  await scene.floor("stone", { size: 9 })
  const saved = async (name: string) => {
    await server.stop()
    const world = new SavedWorld(server.world)
    const stance = [...world.values(/player/)].filter(([key]) => /Motion|OnGround/.test(key))
    check(name, stance.map(([key, value]) => `${key.slice(key.indexOf(" ") + 1)} ${value}`).sort())
    await server.start()
    await player.join()
    await step(5)
  }
  await saved("flying, never moved")
  await player.fly(false)
  await player.moveTo("1.5 1 1.5", { ground: true })
  await player.command("gamemode survival")
  await step(5)
  await saved("standing on the floor")
})
