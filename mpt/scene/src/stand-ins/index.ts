import type { Machine } from "../machine/machine.ts"
import { collections } from "./collections.ts"
import { drawing } from "./drawing.ts"
import { functions } from "./functions.ts"
import { language } from "./language.ts"
import { places } from "./places.ts"
import { registries } from "./registries.ts"
import type { StandIns } from "./stand-in.ts"
import { streams } from "./streams.ts"
import { turns } from "./turns.ts"
import { vectors } from "./vectors.ts"

export function standIns(machine: Machine): StandIns {
  return { ...language(machine), ...functions(machine), ...collections(machine), ...streams(machine), ...vectors(machine), ...registries(machine), ...drawing(machine), ...turns(machine), ...places(machine) }
}
