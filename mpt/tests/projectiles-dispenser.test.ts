import { test } from "mpt"
import { dispense } from "./data/projectiles.ts"

for (const item of ["arrow", "snowball", "ender_pearl"]) {
  test(`dispenser: shoots what is in it (${item})`, async (context) => {
    await dispense(context, "dispenser[facing=east]", `${item} 3`, 20)
  })
}

for (const facing of ["up", "down"]) {
  test(`dispenser: shoots an arrow (${facing})`, async (context) => {
    await dispense(context, `dispenser[facing=${facing}]`, "arrow", 25)
  })
}

test("dropper: an arrow is only dropped", async (context) => {
  await dispense(context, "dropper[facing=east]", "arrow", 6)
})
