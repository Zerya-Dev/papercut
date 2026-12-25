import type { RunProgress, TestRef } from "./runner.ts"

/** The end of the name of an engine that runs behind the proxy. */
export const RECORDED = "-recorded"

export const plainName = (engine: string): string => (engine.endsWith(RECORDED) ? engine.slice(0, -RECORDED.length) : engine)

/** Whoever records packets offers them here. Captures hold data of Mojang, so they never leave this machine. */
export interface PacketSource {
  /** The packets of the newest recording of a test, and what is different in them from the reference. */
  network(request: NetworkRequest): Promise<Network>
  /** One packet with all of its fields, as JSON. Nothing when there is no such packet. */
  packet(capture: string, n: number): Promise<string | undefined>
  /** The same packet as it was sent, before compression, as hexadecimal digits. */
  bytes(capture: string, n: number): Promise<string>
  /** Whether `record` can run this engine. */
  records(engine: string): Promise<boolean>
  /** Runs the test again and records it, on the engine and then on the reference, if that has no recording that fits. */
  record(request: NetworkRequest, signal: AbortSignal): AsyncIterable<RunProgress>
}

export interface NetworkRequest extends TestRef {
  engine: string
  player?: string
}

/** `record` names the engines that a new recording would run. It is empty when nothing can be recorded. */
export type Network = { record: string[] } & (
  | { state: "none" }
  | ({ state: "ready"; packets: Packet[]; comparison?: Comparison | { error: string } } & Recording)
)

export interface Recording {
  capture: string
  /** Milliseconds since 1970. */
  recorded: number
}

export interface Comparison extends Recording {
  reference: string
  differences: PacketDifference[]
}

export type Direction = "s>c" | "c>s"

export interface Packet {
  /** A note of the recorder has no number, and only a `problem`. */
  n?: number
  us: number
  tick?: number
  dir: Direction
  phase?: string
  name?: string
  size?: number
  text?: string
  error?: string
  problem?: string
}

export interface ComparedPacket {
  n: number
  tick?: number
  dir: Direction
  name: string
  text: string
}

/** `a` is the packet of the reference and `b` the one of the open engine. One packet can have several differences. */
export interface PacketDifference {
  kind: "missing" | "extra" | "changed" | "moved"
  a: ComparedPacket | null
  b: ComparedPacket | null
  /** By how many ticks `b` is later. */
  moved?: number
  details: string[]
  /** How many details were left out. */
  more: number
}
