import type { Machine } from "./machine/machine.ts"
import type { JavaObject } from "./machine/values.ts"
import { constantsOf } from "./stand-ins/language.ts"

const TEXTURE = "net/minecraft/core/ClientAsset$ResourceTexture"
const IDENTIFIER = "net/minecraft/resources/Identifier"
const VILLAGER = "net/minecraft/world/entity/npc/villager/VillagerData"
const REGISTRIES = "net/minecraft/core/registries/Registries"
const KEY = "net/minecraft/resources/ResourceKey"
const HOLDER = "net/minecraft/core/Holder"
const SHAPED = "net/minecraft/world/entity/variant/ModelAndTexture"
/** Fields that say which kind of a mob it is, the first that knows the name counts. */
const NAMED = ["variant", "woolColor", "color", "pattern", "type"]
/** What the game takes when nothing else is said. Wolves, cats and frogs know it themselves. */
const USUAL = "temperate"

interface VariantFile {
  asset_id?: string
  baby_asset_id?: string
  model?: string
  assets?: Record<string, string>
  baby_assets?: Record<string, string>
}

/** Some kinds of mobs are constants in the code, others are described by files that a data pack can add to. */
export class Variants {
  private readonly machine: Machine
  private readonly made = new Map<string, JavaObject | undefined>()

  constructor(machine: Machine) {
    this.machine = machine
  }

  set(state: JavaObject, type: string, variant: string | undefined, isBaby: boolean) {
    if (variant && NAMED.some((field) => this.choose(state, field, variant))) return
    const file = this.fileOf(type, variant ?? USUAL)
    if (!file) return
    const cls = classOf(state, "variant")
    const id = isBaby ? file.baby_asset_id ?? file.baby_assets?.wild ?? file.asset_id : file.asset_id ?? file.assets?.wild
    if (cls) this.machine.setField(state, "variant", this.shaped(cls, file))
    else if (id && classOf(state, "texture") === IDENTIFIER) this.machine.setField(state, "texture", this.machine.call(this.texture(id), "texturePath"))
  }

  employ(state: JavaObject, biome: string, profession: string, level: number) {
    if (classOf(state, "villagerData") !== VILLAGER) return
    const { machine } = this
    const [type, work] = [["VILLAGER_TYPE", biome], ["VILLAGER_PROFESSION", profession]].map(([registry, name]) => {
      const id = machine.callStatic(IDENTIFIER, "parse", `(Ljava/lang/String;)L${IDENTIFIER};`, name)
      const key = machine.callStatic(KEY, "create", `(L${KEY};L${IDENTIFIER};)L${KEY};`, machine.staticField(REGISTRIES, registry!, `L${KEY};`).value, id)
      return machine.callStatic(`${HOLDER}$Reference`, "createStandAlone", `(L${HOLDER}Owner;L${KEY};)L${HOLDER}$Reference;`, null, key)
    })
    machine.setField(state, "villagerData", machine.create(VILLAGER, `(L${HOLDER};L${HOLDER};I)V`, type, work, level))
  }

  /** Sets a field to one of its constants. False if it has none of that name. */
  choose(state: JavaObject, field: string, name: string): boolean {
    const cls = classOf(state, field)
    if (!cls || this.machine.ready(cls).parent?.name !== "java/lang/Enum") return false
    const constant = constantsOf(this.machine, cls).find(({ enumName }) => enumName.toLowerCase() === name.replace(/^minecraft:/, ""))
    if (constant) this.machine.setField(state, field, constant)
    return constant !== undefined
  }

  private fileOf(type: string, variant: string): VariantFile | undefined {
    const bytes = this.machine.jar.read(`data/minecraft/${type}_variant/${variant.replace(/^minecraft:/, "")}.json`)
    return bytes && JSON.parse(new TextDecoder().decode(bytes))
  }

  /** A variant with a model of its own. Where it appears in the world is left out. */
  private shaped(cls: string, { asset_id: id, baby_asset_id: babyId, model = "normal" }: VariantFile): JavaObject | undefined {
    const key = `${cls} ${id}`
    if (!this.made.has(key)) {
      const { machine } = this
      const shape = constantsOf(machine, `${cls}$ModelType`).find(({ enumName }) => enumName.toLowerCase() === model)
      const constructor = [...machine.class(cls).methods.values()].find(({ name }) => name === "<init>")!
      const given = constructor.shape.parameters.map((type) => {
        if (type === `L${SHAPED};`) return machine.create(SHAPED, `(Ljava/lang/Object;L${TEXTURE};)V`, shape, this.texture(id!))
        return type === `L${TEXTURE};` ? this.texture(babyId ?? id!) : null
      })
      this.made.set(key, machine.create(cls, constructor.descriptor, ...given))
    }
    return this.made.get(key)
  }

  private texture(id: string): JavaObject {
    const { machine } = this
    return machine.create(TEXTURE, `(L${IDENTIFIER};)V`, machine.callStatic(IDENTIFIER, "parse", `(Ljava/lang/String;)L${IDENTIFIER};`, id))
  }
}

function classOf(state: JavaObject, field: string): string | undefined {
  return state.cls.fields.findLast(({ name }) => name === field)?.type.slice(1, -1)
}
