import { STAGES, type Stage } from "./model.ts"
import { type Area, AREAS, type LayerId, LAYERS, type TerrainState, type TerrainView, VIEWS } from "./state.ts"

type Shown = Pick<TerrainState, "id" | "layer" | "stage" | "view" | "area" | "place" | "cut" | "hollow">

/** Only what the link says. The rest depends on the chunk. */
export function readTerrainAddress(search: string): Partial<Shown> {
  const query = new URLSearchParams(search)
  const one = <T extends string>(name: string, all: readonly T[]): T | undefined => all.find((each) => each === query.get(name))
  const number = (name: string) => (/^-?\d+$/.test(query.get(name) ?? "") ? Number(query.get(name)) : undefined)
  const found = {
    id: query.get("chunk") || undefined,
    layer: one<LayerId>("layer", LAYERS.map(({ id }) => id)),
    stage: one<Stage>("stage", STAGES),
    view: one<TerrainView>("view", VIEWS),
    area: one<Area>("area", AREAS),
    place: number("place"),
    cut: number("cut"),
    hollow: query.has("hollow") ? query.get("hollow") === "yes" : undefined,
  }
  return Object.fromEntries(Object.entries(found).filter(([, value]) => value !== undefined)) as Partial<Shown>
}

export function writeTerrainAddress({ id, layer, stage, view, area, place, cut, hollow }: Shown): string {
  if (id === undefined) return "?"
  return `?${new URLSearchParams({
    chunk: id, layer, ...(layer === "features" && { stage }), view, area, place: String(place), ...(cut !== undefined && { cut: String(cut) }), hollow: hollow ? "yes" : "no",
  })}`
}
