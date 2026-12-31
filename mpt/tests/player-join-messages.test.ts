import { test } from "mpt"

const players = ["Alice", "Bob"] as const

test("player: everybody is told who joins and leaves", { players }, async ({ players: { Alice, Bob }, step, check }) => {
  await step(2)
  check("Alice at the start", Alice.messageKeys())
  check("Bob at the start", Bob.messageKeys())
  await Bob.leave()
  await step(2)
  check("Alice, Bob gone", Alice.messageKeys())
  await Bob.join()
  await step(2)
  check("Alice, Bob back", Alice.messageKeys())
  check("Bob, back", Bob.messageKeys())
})
