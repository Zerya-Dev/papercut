export const MANIFEST = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json"

export const ROOT = "assets/minecraft/"
/** The files of the client that the scene needs, by their path in the jar. */
export const WANTED = new RegExp(`^${ROOT}((blockstates|items|models/(block|item))/.+\\.json|textures/(block|item)/.+\\.png(\\.mcmeta)?|textures/entity/.+\\.png)$`)
