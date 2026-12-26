import { zipSync } from "fflate"
import { expect, test } from "vitest"
import { Jar } from "../src/jar/zip.ts"

test("only the jar with the right SHA-1 is opened", async () => {
  const bytes = zipSync({ "Tried.class": new Uint8Array([1, 2, 3]) })
  const sha1 = Buffer.from(await crypto.subtle.digest("SHA-1", bytes)).toString("hex")
  expect((await Jar.verified(bytes, sha1)).read("Tried.class")).toEqual(new Uint8Array([1, 2, 3]))
  await expect(Jar.verified(bytes, sha1.replace(/^./, (digit) => digit === "0" ? "1" : "0"))).rejects.toThrow("not the one of Mojang")
})
