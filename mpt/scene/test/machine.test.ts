import { zipSync } from "fflate"
import { expect, test } from "vitest"
import { Jar } from "../src/jar/zip.ts"
import { type Limits, Machine } from "../src/machine/machine.ts"
import { assemble, type Pool, u2 } from "./assemble.ts"

const [ICONST_1, LDC, FLOAD_0, FLOAD_1, FMUL, FADD, FRETURN, RETURN, GOTO, NEWARRAY, ANEWARRAY, POP, INVOKESTATIC] = [4, 18, 34, 35, 106, 98, 174, 177, 167, 188, 189, 87, 184]

const jarWith = (bytes: Uint8Array) => Jar.uncheckedForTests(zipSync({ "Tried.class": bytes }))

function machineWith(descriptor: string, code: (pool: Pool) => number[], limits: Partial<Limits> = {}): (...values: number[]) => unknown {
  const bytes = assemble("Tried", [{ name: "run", descriptor, code }])
  const machine = new Machine(jarWith(bytes), limits)
  return (...values) => machine.callStatic("Tried", "run", descriptor, ...values)
}

test("a float is rounded after every step, as in Java", () => {
  const run = machineWith("(FF)F", (pool) => [FLOAD_0!, FLOAD_1!, FMUL!, LDC!, pool.float(0.1), FADD!, FRETURN!])
  const [a, b, c] = [0.1, 0.3, 0.1].map(Math.fround) as [number, number, number]
  expect(run(a, b)).toBe(Math.fround(Math.fround(a * b) + c))
  expect(run(a, b)).not.toBe(Math.fround(a * b + c))
})

test("a loop without an end stops", () => {
  expect(machineWith("()V", () => [GOTO!, 0, 0], { steps: 10_000 })).toThrow("do not come to an end")
})

test("calls without an end stop", () => {
  expect(machineWith("()V", (pool) => [INVOKESTATIC!, ...u2(pool.method("Tried", "run", "()V")), RETURN!])).toThrow("call too deep")
})

test("a class file cannot take all the memory", () => {
  const huge = [17, ...u2(30_000), NEWARRAY!, 10, POP!, GOTO!, ...u2(-6 & 0xffff)]
  expect(machineWith("()V", () => huge, { room: 1_000_000 })).toThrow("too much memory")
})

test("what nothing stands in for gives an object, but never a number", () => {
  expect(machineWith("()V", (pool) => [INVOKESTATIC!, ...u2(pool.method("java/io/File", "createTempFile", "()Ljava/io/File;")), POP!, RETURN!])()).toBe(undefined)
  expect(machineWith("()F", (pool) => [INVOKESTATIC!, ...u2(pool.method("java/io/File", "size", "()F")), FRETURN!])).toThrow("java/io/File.size is asked for a value")
})

test("a broken class file is refused", () => {
  const bytes = assemble("Tried", [{ name: "run", descriptor: "()V", code: () => [ICONST_1!, ANEWARRAY!, 0, 1, RETURN!] }])
  for (const length of [0, 3, 40, bytes.length - 3]) {
    const machine = new Machine(jarWith(bytes.subarray(0, length)))
    expect(() => machine.callStatic("Tried", "run", "()V")).toThrow(/ends too early|not a class file/)
  }
})
