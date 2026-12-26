import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { ROOT, WANTED } from "@mpt/scene/wanted"
import { zipSync } from "fflate"

/** The pictures that a folder like `.mc` has, if it is of the same version. They belong to Mojang and stay outside the repository. */
export function localPictures(minecraft: string | undefined): (version: string) => Promise<Uint8Array | undefined> {
  const packs = new Map<string, Uint8Array>()
  return async (version) => {
    const pack = packs.get(version) ?? (minecraft && await packOf(join(minecraft, "src"), version))
    if (pack) packs.set(version, pack)
    return pack || undefined
  }
}

async function packOf(source: string, version: string): Promise<Uint8Array | undefined> {
  try {
    if (JSON.parse(await readFile(join(source, "version.json"), "utf8")).id !== version) return undefined
    const names = (await readdir(join(source, ROOT), { recursive: true })).map((name) => ROOT + name.replaceAll("\\", "/"))
    const wanted = names.filter((name) => WANTED.test(name))
    if (!wanted.some((name) => name.endsWith(".png"))) return undefined
    return zipSync(Object.fromEntries(await Promise.all(wanted.map(async (name) => [name, await readFile(join(source, name))] as const))))
  } catch {
    return undefined
  }
}
