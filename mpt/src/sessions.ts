import type { Engine } from "./engines.ts"
import { type RoomName, viewDistanceFor } from "./room.ts"
import { Session, type TestPlayers } from "./session.ts"

/** Keeps one session for each engine and starts another one only when it has to. */
export class Sessions {
  readonly #open = new Map<string, Session>()
  /** Engines that did not start, so that not every test waits for the same failure. */
  readonly #unstartable = new Map<string, unknown>()
  readonly #outdated = new Set<string>()

  async get(engine: Engine, players: readonly string[], room?: RoomName, compression?: number): Promise<Session> {
    const viewDistance = viewDistanceFor(room, engine)
    const session = this.#open.get(engine.name)
    const outdated = this.#outdated.delete(engine.name)
    // Players act in the order in which they joined, so an older session is only usable if it gives the same order.
    const isUsable = session && !outdated && !session.broken && !session.worn && session.viewDistance === viewDistance && session.compression === compression
    if (isUsable && session.players.every((player, index) => player === players[index])) return session
    this.#open.delete(engine.name)
    if (this.#unstartable.has(engine.name)) throw this.#unstartable.get(engine.name)
    return this.#start(engine, viewDistance, await session?.closeServer(), compression)
  }

  /** Forgets the running server, so that the next one starts from the program as it is now. */
  async restart(engine: Engine): Promise<void> {
    const session = this.#open.get(engine.name)
    this.#open.delete(engine.name)
    this.#unstartable.delete(engine.name)
    await this.#start(engine, session?.viewDistance, await session?.closeServer(), session?.compression)
  }

  /** The next `get` starts these engines again, because their programs have changed. */
  renew(engines: string[]): void {
    for (const engine of engines) {
      this.#outdated.add(engine)
      this.#unstartable.delete(engine)
    }
  }

  async close(): Promise<void> {
    const sessions = [...this.#open.values()]
    this.#open.clear()
    await Promise.all(sessions.map((session) => session.close()))
  }

  async #start(engine: Engine, viewDistance: number | undefined, players: TestPlayers | undefined, compression?: number): Promise<Session> {
    try {
      const session = await Session.start(engine, viewDistance, players, compression)
      this.#open.set(engine.name, session)
      return session
    } catch (error) {
      this.#unstartable.set(engine.name, error)
      throw error
    }
  }
}
