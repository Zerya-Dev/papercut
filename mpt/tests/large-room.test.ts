import { type Context, test } from "mpt"

const FLYER = {
  "-1 1 0": "observer[facing=west]", "0 1 0": "sticky_piston[facing=east]", "1 1 0": "honey_block", "2 1 0": "honey_block",
  "-1 1 1": "honey_block", "0 1 1": "honey_block", "1 1 1": "sticky_piston[facing=west]", "2 1 1": "observer[facing=east]",
}

/** A block placed in front of the observer starts the machine and is broken again. */
async function start({ player, step }: Context) {
  await player.moveTo("-0.5 4 -1.5")
  await player.hold("stone")
  await player.use("-1 1 0", { face: "west" })
  await step(1)
  await player.break("-2 1 0")
}

// Beyond the usual room: 64 blocks away, and in the corners of what the player sees.
test("large room: redstone works in every corner", { room: "large" }, async ({ scene, player, step }) => {
  const corners = [[-158, -158], [-158, 171], [171, -158], [171, 171], [80, 0]] as const
  for (const [x, z] of corners) {
    await scene.place({
      [`${x} 0 ${z}`]: "stone", [`${x} 1 ${z}`]: "repeater[facing=west,delay=4]", [`${x + 1} 0 ${z}`]: "redstone_lamp",
      [`${x + 1} 1 ${z}`]: "redstone_wire[east=side,west=side]", [`${x - 1} 1 ${z}`]: "stone",
    })
  }
  for (const [x, z] of corners) await player.command(`setblock ${x} ${65} ${z + 1} redstone_block`)
  await step(20)
})

test("large room: flying machine leaves the usual room", { room: "large" }, async (context) => {
  await context.scene.place(FLYER)
  await start(context)
  await context.step(700)
})

// Vanilla moves the centre of the player's view at once, but sends new chunks only after a move by the player.
test("large room: piston pushes the player across a chunk border", { room: "large" }, async ({ scene, player, step }) => {
  await scene.place({ "13 1 0": "sticky_piston[facing=east]", "13 0 0": "stone", "12 1 0": "stone", "12 2 0": "lever[face=floor]" })
  await player.moveTo("7.5 2 0.5")
  await step(1)
  await player.moveTo("14.5 1 0.5")
  await step(1)
  await player.use("12 2 0")
  await step(5)
  await player.moveTo("16.5 1 0.5")
  await step(1)
  await player.use("12 2 0")
  await step(5)
})
