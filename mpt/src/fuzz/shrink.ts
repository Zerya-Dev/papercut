import { AIR } from "../blocks.ts"
import { type Blocks, joinSteps, type Script, type Step } from "../live/script.ts"
import { isDoor, nameOf, standing } from "./blocks.ts"

/** Whether a smaller script still shows a difference. */
export type StillDiffers = (script: Script) => Promise<boolean>

const MOST_TRIES = 600

/** Makes a script as small as it gets, as long as it still shows a difference. */
export async function shrink(script: Script, stillDiffers: StillDiffers): Promise<{ script: Script; tries: number }> {
  let best = script
  let tries = 0
  const seen = new Set([JSON.stringify(script)])

  const attempt = async (change: Partial<Script>): Promise<boolean> => {
    const candidate = { ...best, ...change }
    candidate.scene = standing(candidate.scene)
    candidate.steps = joinSteps(candidate.steps)
    const key = JSON.stringify(candidate)
    if (seen.has(key) || tries >= MOST_TRIES) return false
    seen.add(key)
    tries++
    if (!(await stillDiffers(candidate))) return false
    best = candidate
    return true
  }

  /** Leaves out half of the list, then smaller parts, down to single entries. */
  const thinOut = async <T>(list: () => T[], keep: (rest: T[]) => Partial<Script>) => {
    for (let size = Math.ceil(list().length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
      for (let end = list().length; end > 0; end -= size) {
        const current = list()
        const start = Math.max(0, end - size)
        await attempt(keep([...current.slice(0, start), ...current.slice(end)]))
      }
    }
  }

  for (let before = ""; before !== JSON.stringify(best); ) {
    before = JSON.stringify(best)
    await thinOut(() => best.steps, (steps) => ({ steps }))
    await thinOut(() => Object.entries(best.scene), (blocks) => ({ scene: Object.fromEntries(blocks) }))
    for (let index = 0; index < best.steps.length; index++) {
      for (const simpler of simplerSteps(best.steps[index]!)) {
        if (await attempt({ steps: best.steps.with(index, simpler) })) {
          index--
          break
        }
      }
    }
    for (const position of Object.keys(best.scene)) {
      for (const simpler of simplerStates(best.scene[position] ?? AIR)) {
        if (best.scene[position] && (await attempt({ scene: { ...best.scene, [position]: simpler } as Blocks }))) break
      }
    }
  }
  return { script: best, tries }
}

function simplerSteps(step: Step): Step[] {
  if (step.kind === "step") {
    const fewer = [1, Math.floor(step.ticks / 2), step.ticks - 1].filter((ticks) => ticks >= 1 && ticks < step.ticks)
    return [...new Set(fewer)].map((ticks) => ({ kind: "step", ticks }))
  }
  if (step.kind === "act" && step.action.kind === "use" && step.action.face !== "up") {
    return [{ ...step, action: { ...step.action, face: "up" } }]
  }
  return []
}

/** Stone, or the same block with one property less. */
function simplerStates(state: string): string[] {
  if (state === "stone" || isDoor(state)) return []
  const properties = /\[(.*)\]/.exec(state)?.[1]?.split(",") ?? []
  const fewer = properties.map((_, index) => properties.toSpliced(index, 1))
  return ["stone", ...fewer.map((rest) => (rest.length ? `${nameOf(state)}[${rest.join(",")}]` : nameOf(state)))]
}
