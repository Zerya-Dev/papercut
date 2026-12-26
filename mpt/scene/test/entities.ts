import type { Machine } from "../src/machine/machine.ts"
import type { JavaObject } from "../src/machine/values.ts"
import { avatarsOf, contextOf, providersOf } from "../src/renderers.ts"

/** The renderers of all entities. Paintings need the graphics card, in Java too. */
export function allRenderers(machine: Machine): Map<string, JavaObject> {
  const context = contextOf(machine)
  const renderers = avatarsOf(machine, context)
  for (const [name, make] of providersOf(machine)) if (name !== "painting") renderers.set(name, make(context))
  return renderers
}

export function attempt<T>(run: () => T): T | string {
  try {
    return run()
  } catch (error) {
    return `failed: ${(error as Error).message}`
  }
}
