import { test } from "mpt"

test("advancements: the order in which a part of a tree is granted", async ({ player, step, check }) => {
  await player.command("gamerule show_advancement_messages true")
  await step(3)
  let read = player.messageKeys().length
  for (const which of ["until minecraft:story/mine_diamond", "from minecraft:story/follow_ender_eye", "through minecraft:story/follow_ender_eye"]) {
    await player.command(`advancement grant @s ${which}`)
    await step(3)
    check(which, player.messageKeys().slice(read))
    await player.command("advancement revoke @s everything")
    await step(3)
    read = player.messageKeys().length
  }
})
