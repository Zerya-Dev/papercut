export const ROOT = "assets/minecraft/"
/** The files of the client that blocks and items are drawn with, by their path in the jar. */
export const WANTED = new RegExp(`^${ROOT}((blockstates|items|models/(block|item))/.+\\.json|textures/(block|item)/.+\\.png(\\.mcmeta)?|textures/entity/.+\\.png)$`)
