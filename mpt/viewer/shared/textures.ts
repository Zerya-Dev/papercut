export const MANIFEST = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json"

export const ROOT = "assets/minecraft/"
/** Entity textures that deepslate draws blocks with. */
const ENTITIES = "banner|bell|chest|conduit|copper_golem|creeper|decorated_pot|enderdragon|piglin|player/wide|shulker|skeleton|zombie"

/** The files of the client that the scene needs, by their path in the jar. */
export const WANTED = new RegExp(`^${ROOT}(blockstates/.+\\.json|models/block/.+\\.json|textures/block/.+\\.png(\\.mcmeta)?|textures/entity/(${ENTITIES})/.+\\.png)$`)
