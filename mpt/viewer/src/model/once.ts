/** Remembers its last answer. Good for what many parts of the page ask for after the same change. */
export function lastOf<A extends unknown[], R>(make: (...given: A) => R): (...given: A) => R {
  let last: { given: A; result: R } | undefined
  return (...given) => {
    if (!last || given.some((value, index) => value !== last!.given[index])) last = { given, result: make(...given) }
    return last.result
  }
}
