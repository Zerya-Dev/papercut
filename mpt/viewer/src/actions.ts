import type { RunRequest, TestRef } from "../shared/runner.ts"
import type { Filter } from "./model/list.ts"
import type { Step } from "./model/steps.ts"
import type { Side } from "./model/world.ts"
import type { View } from "./state.ts"

/** What the scene and its timeline need, on any page. */
export interface SceneActions {
  seek(tick: number): void
  jump(direction: 1 | -1): void
  openStep(step: Step): void
  /** To the next step in the list, or the one before. */
  moveStep(direction: 1 | -1): void
  showBefore(before: boolean): void
  play(playing: boolean): void
  setSpeed(speed: number): void
  setSide(side: Side): void
  setPlayer(player: string): void
  select(key: string | undefined): void
  hover(key: string | undefined): void
}

export interface TextureActions {
  downloadTextures(): void
  setTextures(on: boolean): void
  closeConsent(closed: boolean): void
}

/** Everything a person can do in the page. */
export interface Actions extends SceneActions, TextureActions {
  openTest(test: TestRef): void
  openRun(id: string): void
  /** Back to the summary of all tests. */
  close(): void
  setView(view: View): void
  setFilter(filter: Partial<Filter>): void
  /** Opens the source of the open test at this line in the person's own editor. */
  openInEditor(line: number): void
  run(request: RunRequest): void
  stop(): void
  toggleTheme(): void
  help(): void
}
