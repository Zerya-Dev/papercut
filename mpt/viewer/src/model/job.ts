import { hasEnded, type Job, type JobTest, type Phase, type ServerResult } from "../../shared/job.ts"
import { plainName, RECORDED } from "../../shared/network.ts"

const isRecording = ({ request }: ServerResult): boolean => request.engine.endsWith(RECORDED)

/** The server that a job runs on, as people call it. */
export const serverOf = ({ request }: ServerResult): string => plainName(request.engine)

/** How far a job is, in a few words. */
export function progressOf(job: Job): string {
  const later = job.request.more ?? []
  return later.length === 0 ? now(job) : `${now(job)}, then ${later.join(", then ")}`
}

function now(job: Job): string {
  if (isRecording(job)) return job.phases.at(-1)?.name ?? `Recording the packets on ${serverOf(job)}`
  const running = job.tests.find(({ state }) => state === "running")
  const isPlaying = job.phases.length === 0 || job.phases.at(-1)!.name === "Running the tests"
  if (!isPlaying || !running) return job.phases.at(-1)?.name ?? `Starting on ${serverOf(job)}`
  return `Test ${Math.min(job.tests.filter(hasEnded).length + 1, job.tests.length)} of ${job.tests.length} on ${serverOf(job)}: ${running.name}`
}

/** How a job ended on one server: how many tests had each result, and what else there is to say. */
export interface ServerEnd {
  server: string
  counts: [state: JobTest["state"], amount: number][]
  words: string | undefined
}

const ORDER: JobTest["state"][] = ["fail", "error", "setup-failed", "flaky", "unconfirmed", "pass", "recorded", "explored", "unsupported"]

/** What came out of a job that has ended, for each of its servers. */
export const endsOf = (job: Job): ServerEnd[] => [...job.earlier, job].map((each) => {
  const { status, tests, message } = each
  const ended = tests.filter(hasEnded)
  const counts = ORDER.flatMap((state): ServerEnd["counts"] => {
    const amount = ended.filter((test) => test.state === state).length
    return amount > 0 ? [[state, amount]] : []
  })
  const isRecorded = isRecording(each) && status === "done"
  const words = status === "broken" ? (message ?? "It broke.") : status === "stopped" ? "Stopped" : isRecorded ? "The packets are recorded." : counts.length === 0 ? "Nothing had to run" : undefined
  return { server: serverOf(each), counts: isRecorded ? [] : counts, words }
})

export function durationOf({ began, ended }: Phase, now: number): string {
  const seconds = Math.max(0, Math.floor(((ended ?? now) - began) / 1000))
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}

/** The last lines that say something. */
export const lastLines = ({ log }: Pick<Job, "log">, most: number): string[] => log.filter((line) => line.trim() !== "").slice(-most)
