import type { Machine } from "./machine/machine.ts"
import { JavaObject, type Value } from "./machine/values.ts"
import type { Keyed } from "./stand-ins/keyed.ts"
import { constantsOf } from "./stand-ins/language.ts"
import { entriesOf, KEY, registryOf } from "./stand-ins/registries.ts"

const RENDERER = "net/minecraft/client/renderer/entity"
const FILES = "net/minecraft/server/packs/resources/ResourceManager"
const VILLAGER = "net/minecraft/client/resources/metadata/animation/VillagerMetadataSection"
const MODELS = "net/minecraft/client/model/geom/EntityModelSet"

/** What the renderers of the game get to build their models with. All but the shapes is for drawing, and missing. */
export function contextOf(machine: Machine): JavaObject {
  const constructor = [...machine.class(`${RENDERER}/EntityRendererProvider$Context`).methods.values()].find(({ name }) => name === "<init>")!
  const given = constructor.shape.parameters.map((type) => {
    if (type === `L${MODELS};`) return machine.callStatic(MODELS, "vanilla", `()L${MODELS};`)
    return type === `L${FILES};` ? filesOf(machine) : null
  })
  return machine.create(`${RENDERER}/EntityRendererProvider$Context`, constructor.descriptor, ...given)
}

/** Renderers only look into the files beside textures, for the hats of villagers. */
function filesOf(machine: Machine): JavaObject {
  const maybe = (value: Value) => machine.callStatic("java/util/Optional", "ofNullable", "", value)
  const hatOf = (path: string) => {
    const bytes = machine.jar.read(`assets/minecraft/${path}.mcmeta`)
    const name = bytes && JSON.parse(new TextDecoder().decode(bytes)).villager?.hat
    const hat = constantsOf(machine, `${VILLAGER}$Hat`).find(({ enumName }) => enumName.toLowerCase() === name)
    return hat ? machine.create(VILLAGER, `(L${VILLAGER}$Hat;)V`, hat) : null
  }
  return new JavaObject(machine.define("files", { interfaces: [FILES], methods: {
    getResource: (_, id) => {
      const file = new JavaObject(machine.define("file", { methods: { metadata: (self) => self, getSection: () => maybe(hatOf(machine.call(id, "getPath"))) } }))
      return maybe(file)
    },
  } }))
}

/** What makes the renderer of each entity, by the name of the entity. */
export function providersOf(machine: Machine): Map<string, (context: JavaObject) => JavaObject> {
  machine.refill()
  // Otherwise each kind of entity is looked up in the code that updates saved worlds of older versions.
  machine.staticField("net/minecraft/SharedConstants", "CHECK_DATA_FIXER_SCHEMA", "Z").value = 0
  const registry = registryOf(machine, () => machine.staticField("net/minecraft/client/core/registries/ClientRegistries", "ENTITY_RENDERER", KEY).value)
  machine.callStatic(`${RENDERER}/EntityRenderers`, "bootstrap", "(Lnet/minecraft/core/WritableRegistry;)V", registry)
  return new Map(entriesOf(registry).map(({ key, value }) => [
    machine.call(machine.call(key, "identifier"), "getPath"),
    (context: Value) => {
      machine.refill()
      return machine.call(value, "create", context)
    },
  ]))
}

/** The two shapes of players are not kinds of entities of their own, and have renderers beside the others. */
export function avatarsOf(machine: Machine, context: JavaObject): Map<string, JavaObject> {
  machine.refill()
  const avatars = machine.callStatic(`${RENDERER}/EntityRenderers`, "createAvatarRenderers", `(L${RENDERER}/EntityRendererProvider$Context;)Ljava/util/Map;`, context)
  return new Map((avatars.keyed as Keyed).all().map(({ key, value }) => [`player_${machine.text(key).toLowerCase()}`, value]))
}
