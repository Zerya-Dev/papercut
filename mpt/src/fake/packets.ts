import type { Action, Pos } from "../protocol.ts"

export type FromPlayer = { type: "login"; name: string } | { type: "act"; action: Action } | { type: "accept" } | { type: "status" }

export type ToPlayer =
  | { type: "welcome"; compression?: number }
  | { type: "status"; minecraft: string }
  | { type: "block"; pos: Pos; state: string }
  | { type: "message"; text: string }
  | { type: "marker"; tick: number }
  | { type: "kick"; reason: string }
