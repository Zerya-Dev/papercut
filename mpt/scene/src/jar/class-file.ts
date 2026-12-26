export interface Member {
  name: string
  descriptor: string
  flags: number
  code?: Code
  /** The value of a constant. */
  constant?: number | bigint | string
}

export interface Code {
  locals: number
  stack: number
  bytes: Uint8Array
  handlers: Handler[]
}

export interface Handler {
  from: number
  to: number
  at: number
  /** Nothing for `finally`. */
  type: string | undefined
}

export interface MemberRef {
  kind: "field" | "method"
  owner: string
  name: string
  descriptor: string
}

export interface Bootstrap {
  method: MemberRef
  arguments: Constant[]
}

export interface Dynamic {
  kind: "dynamic"
  bootstrap: number
  name: string
  descriptor: string
}

export type Constant =
  | { kind: "text" | "string" | "class" | "methodType"; value: string }
  | { kind: "int" | "float" | "double"; value: number }
  | { kind: "long"; value: bigint }
  | { kind: "nameAndType"; name: string; descriptor: string }
  | { kind: "methodHandle"; type: number; method: MemberRef }
  | MemberRef
  | Dynamic

export const STATIC = 0x8
export const BRIDGE = 0x40
export const ABSTRACT = 0x400
export const INTERFACE = 0x200

const MAGIC = 0xcafebabe
const TEXT = new TextDecoder()

/** What a class file says, with the parts that only debuggers and compilers need left out. */
export class ClassFile {
  readonly name: string
  readonly parent: string | undefined
  readonly flags: number
  readonly interfaces: string[]
  readonly fields: Member[]
  readonly methods: Member[]
  readonly bootstraps: Bootstrap[] = []
  private readonly pool: Pool

  constructor(bytes: Uint8Array) {
    const reader = new Reader(bytes)
    if (reader.u4() !== MAGIC) throw new Error("this is not a class file")
    reader.skip(4)
    this.pool = new Pool(reader)
    this.flags = reader.u2()
    this.name = this.className(reader.u2())
    const parent = reader.u2()
    this.parent = parent ? this.className(parent) : undefined
    this.interfaces = reader.list(() => this.className(reader.u2()))
    this.fields = reader.list(() => this.member(reader))
    this.methods = reader.list(() => this.member(reader))
    this.attributes(reader, (name, body) => {
      if (name === "BootstrapMethods") {
        body.list(() => this.bootstraps.push({
          method: (this.constant(body.u2()) as { method: MemberRef }).method,
          arguments: body.list(() => this.constant(body.u2())),
        }))
      }
    })
  }

  constant(index: number): Constant {
    return this.pool.constant(index)
  }

  private className(index: number): string {
    return (this.constant(index) as { value: string }).value
  }

  private text(index: number): string {
    return (this.constant(index) as { value: string }).value
  }

  private member(reader: Reader): Member {
    const member: Member = { flags: reader.u2(), name: this.text(reader.u2()), descriptor: this.text(reader.u2()) }
    this.attributes(reader, (name, body) => {
      if (name === "Code") member.code = this.code(body)
      if (name === "ConstantValue") member.constant = (this.constant(body.u2()) as { value: string | number | bigint }).value
    })
    return member
  }

  private code(body: Reader): Code {
    const stack = body.u2()
    const locals = body.u2()
    const bytes = body.take(body.u4())
    const handlers = body.list(() => {
      const [from, to, at, type] = [body.u2(), body.u2(), body.u2(), body.u2()]
      return { from, to, at, type: type ? this.className(type) : undefined }
    })
    return { stack, locals, bytes, handlers }
  }

  private attributes(reader: Reader, visit: (name: string, body: Reader) => void) {
    reader.list(() => {
      const name = this.text(reader.u2())
      visit(name, new Reader(reader.take(reader.u4())))
    })
  }
}

type Entry = { tag: number; at: number }

class Pool {
  private readonly entries: (Entry | undefined)[]
  private readonly known: (Constant | undefined)[] = []
  private readonly reader: Reader

  constructor(reader: Reader) {
    this.reader = new Reader(reader.bytes)
    this.entries = [undefined]
    const amount = reader.u2()
    while (this.entries.length < amount) {
      const tag = reader.u1()
      this.entries.push({ tag, at: reader.at })
      if (tag === 5 || tag === 6) this.entries.push(undefined)
      reader.skip(tag === 1 ? reader.u2() : sizeOf(tag))
    }
  }

  constant(index: number): Constant {
    return this.known[index] ??= this.read(index)
  }

  private read(index: number): Constant {
    const entry = this.entries[index]
    if (!entry) throw new Error(`the class file has no constant ${index}`)
    const reader = this.reader
    const text = (at: number) => (this.constant(at) as { value: string }).value
    reader.at = entry.at
    switch (entry.tag) {
      case 1: return { kind: "text", value: reader.text(reader.u2()) }
      case 3: return { kind: "int", value: reader.u4() | 0 }
      case 4: return { kind: "float", value: reader.f4() }
      case 5: return { kind: "long", value: reader.i8() }
      case 6: return { kind: "double", value: reader.f8() }
      case 7: return { kind: "class", value: text(reader.u2()) }
      case 8: return { kind: "string", value: text(reader.u2()) }
      case 16: return { kind: "methodType", value: text(reader.u2()) }
      case 12: {
        const [name, descriptor] = [reader.u2(), reader.u2()]
        return { kind: "nameAndType", name: text(name), descriptor: text(descriptor) }
      }
      case 9: case 10: case 11: {
        const [owner, member] = [reader.u2(), reader.u2()]
        const { name, descriptor } = this.constant(member) as { name: string; descriptor: string }
        return { kind: entry.tag === 9 ? "field" : "method", owner: text(owner), name, descriptor }
      }
      case 15: {
        const [type, method] = [reader.u1(), reader.u2()]
        return { kind: "methodHandle", type, method: this.constant(method) as MemberRef }
      }
      case 17: case 18: {
        const [bootstrap, member] = [reader.u2(), reader.u2()]
        const { name, descriptor } = this.constant(member) as { name: string; descriptor: string }
        return { kind: "dynamic", bootstrap, name, descriptor }
      }
      default: throw new Error(`the class file has a constant of the unknown kind ${entry.tag}`)
    }
  }
}

function sizeOf(tag: number): number {
  if (tag === 5 || tag === 6) return 8
  if (tag === 15) return 3
  if (tag === 7 || tag === 8 || tag === 16 || tag === 19 || tag === 20) return 2
  if ((tag >= 3 && tag <= 4) || (tag >= 9 && tag <= 12) || tag === 17 || tag === 18) return 4
  throw new Error(`the class file has a constant of the unknown kind ${tag}`)
}

export class Reader {
  at = 0
  readonly bytes: Uint8Array
  private readonly view: DataView

  constructor(bytes: Uint8Array) {
    this.bytes = bytes
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  u1 = () => this.view.getUint8(this.move(1))
  u2 = () => this.view.getUint16(this.move(2))
  u4 = () => this.view.getUint32(this.move(4))
  f4 = () => this.view.getFloat32(this.move(4))
  f8 = () => this.view.getFloat64(this.move(8))
  i8 = () => this.view.getBigInt64(this.move(8))

  skip(amount: number) {
    this.move(amount)
  }

  take(amount: number): Uint8Array {
    const from = this.move(amount)
    return this.bytes.subarray(from, from + amount)
  }

  list<T>(read: () => T): T[] {
    return Array.from({ length: this.u2() }, read)
  }

  /** Class files write some characters in their own way, but no name that we need has them. */
  text(length: number): string {
    return TEXT.decode(this.take(length))
  }

  private move(amount: number): number {
    const from = this.at
    if (from + amount > this.bytes.length) throw new Error("the class file ends too early")
    this.at = from + amount
    return from
  }
}
