import type { Probe } from "../../../src/protocol.ts"

/** One line for any probe, also for a kind that this viewer has never heard of: its name, then whatever it holds. */
export function describeProbe(probe: Probe): string {
  const { tick: _, kind, ...rest } = probe as { tick: number; kind: string } & Record<string, unknown>
  const { entity, window, change, ...details } = rest
  const subject = [kind, entity, window !== kind ? window : undefined, change].filter((part) => part !== undefined).map(text)
  return [subject.join(" "), ...Object.entries(details).map(([name, value]) => `${name} ${text(value)}`)].join(", ")
}

function text(value: unknown): string {
  if (Array.isArray(value)) return value.length ? value.map(text).join(" ") : "none"
  return typeof value === "object" ? JSON.stringify(value) : String(value)
}
