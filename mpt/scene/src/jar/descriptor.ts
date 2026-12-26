export interface Shape {
  parameters: string[]
  result: string
}

const known = new Map<string, Shape>()

/** What `(FLjava/lang/String;)V` takes and gives. */
export function shapeOf(descriptor: string): Shape {
  let shape = known.get(descriptor)
  if (!shape) {
    const end = descriptor.lastIndexOf(")")
    shape = {
      parameters: descriptor.slice(1, end).match(/\[*(?:L[^;]+;|[BCDFIJSZ])/g) ?? [],
      result: descriptor.slice(end + 1),
    }
    known.set(descriptor, shape)
  }
  return shape
}

/** Long and double numbers take two places on the stack and among the local variables. */
export const placesOf = (type: string) => type === "J" || type === "D" ? 2 : 1

/** `Lnet/minecraft/Thing;` is the class `net/minecraft/Thing`, an array keeps its brackets. */
export const classIn = (type: string) => type.startsWith("L") ? type.slice(1, -1) : type

export function zeroOf(type: string): null | number | bigint {
  if (type.startsWith("L") || type.startsWith("[")) return null
  return type === "J" ? 0n : 0
}
