import { test } from "mpt"

const text = (value: string) => [value.length, ...Buffer.from(value)]
const packet = (...body: number[]) => [body.length, ...body]

/** All that a client says up to the end of the configuration, without waiting for an answer. */
function beginOfLogin(protocol: number, minecraft: string, name: string): Uint8Array {
  const version = protocol < 128 ? [protocol] : [(protocol & 127) | 128, protocol >> 7]
  return Uint8Array.from([
    ...packet(0, ...version, ...text("localhost"), 0x63, 0xdd, 2),
    ...packet(0, ...text(name), ...new Array<number>(16).fill(0)),
    ...packet(3),
    ...packet(7, 1, ...text("minecraft"), ...text("core"), ...text(minecraft)),
  ])
}

test("connection: whoever hangs up during the login is never seen", async ({ server, player, step, check }) => {
  const { protocol, minecraft } = await server.status()
  await server.call([beginOfLogin(protocol, minecraft, "Ghost")])
  await step(5)
  check("told", player.messageKeys())
  check("still answers", (await server.status()).pong)
  await player.command("gamemode creative Ghost", { mayBeUnknown: true })
  await step(1)
  check("there", player.messageKeys())
})

test("connection: a player who leaves and comes back at once has everything", async ({ player, step, check }) => {
  await player.command("give @s stick 7")
  await player.command("give @s iron_sword[damage=5]")
  await player.command("experience add @s 3 levels")
  await step(2)
  await player.leave()
  await step(1)
  await player.join()
  await step(2)
  await player.command("clear @s stick 0")
  await player.command("clear @s iron_sword[damage=5] 0")
  await player.command("experience query @s levels")
  await step(1)
  check("has", player.messageKeys())
})
