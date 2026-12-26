/** A small class file with static methods, for tests without the game. */
export function assemble(name: string, methods: { name: string; descriptor: string; code: (pool: Pool) => number[] }[]): Uint8Array {
  const pool = new Pool()
  const [self, parent, code] = [pool.type(name), pool.type("java/lang/Object"), pool.text("Code")]
  const bodies = methods.flatMap((method) => {
    const bytes = method.code(pool)
    return [...u2(8), ...u2(pool.text(method.name)), ...u2(pool.text(method.descriptor)), ...u2(1), ...u2(code), ...u4(12 + bytes.length), ...u2(8), ...u2(8), ...u4(bytes.length), ...bytes, ...u2(0), ...u2(0)]
  })
  return new Uint8Array([...u4(0xcafebabe), ...u2(0), ...u2(69), ...u2(pool.entries.length + 1), ...pool.entries.flat(), ...u2(0x20), ...u2(self), ...u2(parent), ...u2(0), ...u2(0), ...u2(methods.length), ...bodies, ...u2(0)])
}

export class Pool {
  readonly entries: number[][] = []

  text = (value: string) => this.add([1, ...u2(value.length), ...new TextEncoder().encode(value)])
  type = (name: string) => this.add([7, ...u2(this.text(name))])
  float = (value: number) => this.add([4, ...new Uint8Array(new Uint32Array(new Float32Array([value]).buffer).reverse().buffer).reverse()])
  method = (owner: string, name: string, descriptor: string) => this.add([10, ...u2(this.type(owner)), ...u2(this.add([12, ...u2(this.text(name)), ...u2(this.text(descriptor))]))])

  private add(entry: number[]): number {
    return this.entries.push(entry)
  }
}

export const u2 = (value: number) => [(value >> 8) & 255, value & 255]
const u4 = (value: number) => [...u2(value >>> 16), ...u2(value & 0xffff)]
