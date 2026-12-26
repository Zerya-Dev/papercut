import { type Client, Looks } from "@mpt/scene"
import type { TextureActions } from "./actions.ts"
import { type ClientJar, downloadClient, savedClient, saveClient } from "./client-jar.ts"
import type { GameState, Store } from "./state.ts"

/** What belongs to Mojang: pictures of blocks and items, and the client with its mobs. Without them the scene has simple shapes. */
export class GameFiles<State extends GameState> {
  readonly actions: TextureActions
  private readonly store: Store<State>
  private readonly dress: (looks: Looks) => void
  private readonly local: (version: string) => Promise<Uint8Array | undefined>
  private version: string | undefined
  private readonly plain = new Looks()
  private textured: Looks | undefined
  private client: Client | undefined

  /** `local` gives pictures that are on this machine anyway, without mobs. */
  constructor(store: Store<State>, dress: (looks: Looks) => void, local: (version: string) => Promise<Uint8Array | undefined> = async () => undefined) {
    this.store = store
    this.dress = dress
    this.local = local
    this.actions = {
      downloadClient: () => void this.download(),
      setTextures: (textures) => {
        localStorage.setItem("textures", textures ? "on" : "off")
        this.set({ textures })
        this.wear()
      },
      closeConsent: (closed) => {
        localStorage.setItem("consent", closed ? "closed" : "open")
        this.set({ consentClosed: closed })
      },
    }
  }

  /** Takes what is there. This never asks another server. */
  async use(version: string) {
    if (this.version === version) return
    this.version = version
    this.textured = this.client = undefined
    this.wear()
    try {
      const [saved, pictures] = await Promise.all([savedClient(version), this.local(version)])
      if (this.version !== version) return
      if (!saved) this.set({ assets: { blocks: pictures !== undefined, client: { state: "missing" } } })
      if (pictures ?? saved) await this.draw(version, pictures ?? saved!.bytes)
      if (saved) await this.open(version, saved)
    } catch (error) {
      this.failed(version, error)
    }
  }

  private async download() {
    const version = this.version!
    this.tell({ state: "downloading", received: 0, total: 0 })
    try {
      const jar = await downloadClient(version, (received, total) => this.version === version && this.tell({ state: "downloading", received, total }))
      await this.open(version, jar)
      await saveClient(version, jar)
      if (this.version === version && !this.textured) await this.draw(version, jar.bytes)
    } catch (error) {
      this.failed(version, error)
    }
  }

  private async draw(version: string, archive: Uint8Array) {
    const { Resources } = await import("@mpt/scene/resources")
    const looks = new Looks(await Resources.load(archive))
    if (this.version !== version) return
    if (this.client) looks.join(this.client)
    this.textured = looks
    this.set({ assets: { blocks: true, client: this.store.state.assets?.client ?? { state: "missing" } } })
    this.wear()
  }

  private async open(version: string, { bytes, sha1 }: ClientJar) {
    const { openClient } = await import("@mpt/scene/client")
    const client = await openClient(bytes, sha1)
    if (this.version !== version) return
    this.client = client
    this.textured?.join(client)
    this.tell({ state: "ready" })
    this.wear()
  }

  private wear() {
    this.dress(this.store.state.textures && this.textured ? this.textured : this.plain)
  }

  private failed(version: string, error: unknown) {
    if (this.version === version) this.tell({ state: "failed", message: `${(error as Error).message}.` })
  }

  private tell(client: NonNullable<GameState["assets"]>["client"]) {
    this.set({ assets: { blocks: this.textured !== undefined, client } })
  }

  private set(change: Partial<GameState>) {
    this.store.set(change as Partial<State>)
  }
}
