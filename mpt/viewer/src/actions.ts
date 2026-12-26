import type { BenchWish } from "../shared/bench.ts"
import type { RunRequest, TestRef } from "../shared/runner.ts"
import type { Range } from "./model/range.ts"
import type { Filter } from "./model/list.ts"
import type { Step } from "./model/steps.ts"
import type { View } from "./state.ts"

/** What the scene and its timeline need, on any page. */
export interface SceneActions {
  seek(tick: number): void
  jump(direction: 1 | -1): void
  openStep(step: Step): void
  /** To the next step in the list, or the one before. */
  moveStep(direction: 1 | -1): void
  play(playing: boolean): void
  setSpeed(speed: number): void
  setPlayer(player: string): void
  select(key: string | undefined): void
  hover(key: string | undefined): void
  /** Moves the timeline to a part of the run. */
  showRange(range: Range): void
}

export interface TextureActions {
  /** Minecraft's own client, from Mojang, with pictures and mobs. */
  downloadClient(): void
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
  /** One server after another. The page goes to the open test when that is the only one. */
  run(request: Omit<RunRequest, "engine">, servers: readonly string[]): void
  /** Shows the open test on this server, or what was recorded. */
  showServer(name: string): void
  /** Puts another server into the second scene. */
  compareWith(name: string): void
  showBenches(isBench: boolean): void
  openBench(id: string): void
  startBench(wish: BenchWish | "continue"): void
  stopBench(): void
  switchScene(name: string): void
  setRounds(rounds: number): void
  switchBenchServer(name: string): void
  /** The server that the whole page is about. */
  setMain(name: string): void
  /** Puts these servers beside it, on the whole page. None of them ends the comparison. */
  compare(others: readonly string[]): void
  stop(): void
  /** Everything that the programs of the last job said. */
  showOutput(): void
  toggleTheme(): void
  help(): void
}
