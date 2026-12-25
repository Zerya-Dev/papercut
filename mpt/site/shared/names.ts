export const shortName = (path: string): string => path.slice(path.lastIndexOf("/") + 1).replace(/(\.test)?\.[cm]?tsx?$/, "")
