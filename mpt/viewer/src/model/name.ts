import type { TestRef } from "../../shared/runner.ts"

/** The parts of `piston: pushes a block (north)`. */
export interface TestName {
  subject: string
  /** What is left without the subject and the variant. */
  statement: string
  variant?: string
}

const SUBJECT = /^([^:()]+): +(\S.*)$/
const VARIANT = /^(.*\S) *\(([^()]+)\)$/

/** A test without a subject in its name belongs to its file. */
export function readName({ file, name }: TestRef): TestName {
  const [, subject = subjectOf(file), rest = name] = SUBJECT.exec(name) ?? []
  const [, statement = rest, variant] = VARIANT.exec(rest) ?? []
  return { subject, statement, ...(variant !== undefined && { variant }) }
}

const subjectOf = (file: string): string => file.slice(file.lastIndexOf("/") + 1).replace(/(\.test)?\.[cm]?tsx?$/, "").replaceAll("-", " ")
