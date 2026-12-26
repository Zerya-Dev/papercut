import type { Machine } from "../machine/machine.ts"
import { JavaObject } from "../machine/values.ts"
import type { StandIns } from "./stand-in.ts"

const TYPE = "net/minecraft/client/renderer/rendertype/RenderType"
const IDENTIFIER = "net/minecraft/resources/Identifier"

/** How something is drawn is the matter of the graphics card. Here only its name and the texture are kept. */
export function drawing(machine: Machine): StandIns {
  const typeOf = (name: string, values: unknown[]) => {
    const type = new JavaObject(machine.class(TYPE))
    type.kind = name
    type.texture = values.find((value) => value instanceof JavaObject && machine.isInstance(value, IDENTIFIER)) ?? null
    return type
  }
  return {
    [TYPE]: { isHollow: true, methods: { outline: () => machine.callStatic("java/util/Optional", "empty", "") } },
    "net/minecraft/client/renderer/culling/Frustum": { isHollow: true },
    "net/minecraft/client/renderer/rendertype/RenderTypes": { anyMethod: typeOf, anyValue: (name) => typeOf(name, []) },
    "net/minecraft/client/renderer/pipeline/RenderPipelines": { isHollow: true },
  }
}
