import { test } from "mpt"
import { fly, seed } from "./data/projectiles.ts"

for (const type of ["arrow", "snowball", "egg", "ender_pearl"]) {
  test(`entity: a projectile flies through air (${type})`, async (context) => {
    const { scene } = context
    await scene.spawn(type, "0.5 20 0.5", "{Motion:[0.3d,0.5d,0.7d]}", seed)
    await fly(context, 30)
  })
}

for (const type of ["arrow", "snowball", "egg"]) {
  test(`entity: a projectile crosses water (${type})`, async (context) => {
    const { scene } = context
    const water: Record<string, string> = {}
    for (let x = -1; x <= 1; x++)
      for (let z = 1; z <= 6; z++) {
        water[`${x} 0 ${z}`] = "stone"
        for (let y = 1; y <= 4; y++) water[`${x} ${y} ${z}`] = "water"
      }
    await scene.place(water)
    await scene.spawn(type, "0.5 3.5 -1.5", "{Motion:[0.0d,0.2d,0.9d]}", seed)
    await fly(context, 25)
  })
}

for (const type of ["arrow", "snowball", "ender_pearl"]) {
  test(`entity: a projectile hits a wall and a floor (${type})`, async (context) => {
    const { scene } = context
    await scene.floor("stone", { size: 9 })
    await scene.place({ "0 1 4": "stone", "0 2 4": "stone", "0 3 4": "stone" })
    await scene.spawn(type, "0.3 3 0.5", "{Motion:[0.02d,-0.1d,1.3d]}", seed)
    await scene.spawn(type, "2.5 4 0.5", "{Motion:[0.1d,-0.9d,0.1d]}", seed)
    await fly(context, 14)
  })
}
