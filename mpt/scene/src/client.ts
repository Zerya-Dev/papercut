import { ROOT } from "./draw/wanted.ts"
import type { ModelOf } from "./draw/entities.ts"
import { Jar } from "./jar/zip.ts"
import { Mobs } from "./mobs.ts"

/** What of the game's client draws mobs. */
export interface Client {
  modelOf: ModelOf
  /** A PNG, by a name such as `entity/cow/cow_temperate`. */
  texture(name: string): Uint8Array | undefined
}

/** Runs the model code of a client, but only of the one that has the SHA-1 from Mojang's list of versions. */
export async function openClient(bytes: Uint8Array<ArrayBuffer>, sha1: string): Promise<Client> {
  const jar = await Jar.verified(bytes, sha1)
  // Takes a second, which a scene without mobs does not need.
  let mobs: Mobs | undefined
  const broken = new Set<string>()
  return {
    modelOf(entity) {
      if (broken.has(entity.type)) return undefined
      try {
        return (mobs ??= new Mobs(jar)).modelOf(entity)
      } catch (error) {
        broken.add(entity.type)
        console.error(`the model of ${entity.type} does not work`, error)
        return undefined
      }
    },
    texture: (name) => jar.read(`${ROOT}textures/${name}.png`),
  }
}
