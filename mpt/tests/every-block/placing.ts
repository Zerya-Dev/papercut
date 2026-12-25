import type { BlockKind } from "mpt"
import { itemFor } from "./by-hand.ts"
import { FAMILY_NAMES } from "./families.ts"

/** Hundreds of clicks take longer than the usual 30 s where a computer is busy. */
export const SLOWLY = { timeout: 120_000 }

export const placeable = (kinds: BlockKind[]): BlockKind[] => kinds.filter(itemFor)

/** No item places one of the others. */
export const PLACED_FAMILIES = FAMILY_NAMES.filter((family) => family !== "fluids and fire")
