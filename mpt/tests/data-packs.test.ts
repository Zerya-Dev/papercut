import { type Context, test } from "mpt"

type Pack = Readonly<Record<string, unknown>>
type Doing = Pick<Context, "player" | "server" | "step">

/** Which of the blocks are in a tag, or `no such tag`. A command with an unknown tag does not run at all. */
async function blocksIn({ player, step }: Doing, tag: string, blocks: readonly string[]): Promise<string> {
  const before = player.messages().length
  for (const [index, block] of blocks.entries()) {
    await player.command(`setblock ${index} 100 0 ${block}`)
    await player.command(`execute if block ${index} 100 0 #${tag}`)
  }
  await step()
  const answers = player.messages().slice(before).filter((text) => !/^Changed the block|^Could not set/.test(text))
  if (answers.some((text) => /Unknown block tag/.test(text))) return "no such tag"
  return blocks.filter((_, index) => answers[index] === "Test passed").join(" ") || "empty"
}

async function reload({ player, step }: Doing): Promise<string> {
  const before = player.messages().length
  await player.command("reload")
  await step()
  return player.messages().slice(before).includes("Reload failed; keeping old data") ? "fails" : "works"
}

const SEEN = ["stone", "dirt", "bricks", "clay"]
const optional = (id: string) => ({ id, required: false })
const tag = (values: unknown[], more: object = {}) => ({ ...more, values })

test("data pack: tags with missing entries, broken files and circles", async (context) => {
  const { scene, server, check } = context
  await scene.place({ "0 0 0": "stone" })
  const tags: Record<string, unknown> = {
    plain: tag(["stone", "dirt"]),
    nested: tag(["bricks", "#t:plain"]),
    missing: tag(["stone", "no_such_block"]),
    missing_optional: tag(["stone", optional("no_such_block")]),
    nested_missing: tag(["bricks", "#t:missing"]),
    nested_missing_optional: tag(["bricks", optional("#t:missing")]),
    unknown_tag: tag(["stone", "#t:nowhere"]),
    unknown_tag_optional: tag(["stone", optional("#t:nowhere")]),
    broken: "{",
    nested_broken: tag(["bricks", "#t:broken"]),
    no_values: {},
    empty: tag([]),
    nested_empty: tag(["bricks", "#t:empty"]),
    circle_a: tag(["stone", "#t:circle_b"]),
    circle_b: tag(["dirt", "#t:circle_a"]),
    beside_circle: tag(["clay", "#t:circle_a"]),
    "in/folder": tag(["clay"]),
  }
  await server.addPack("tags", Object.fromEntries(Object.entries(tags).map(([name, content]) => [`data/t/tags/block/${name}.json`, content])))
  const seen: Record<string, string> = { reload: await reload(context) }
  for (const name of Object.keys(tags)) seen[name] = await blocksIn(context, `t:${name}`, SEEN)
  check("holds", seen)
})

test("data pack: a tag contains itself", async (context) => {
  const { scene, server, check } = context
  await scene.place({ "0 0 0": "stone" })
  for (const [name, entry] of Object.entries({ required: "#t:round", optional: optional("#t:round") })) {
    await server.addPack("round", { "data/t/tags/block/round.json": tag(["stone", entry]) })
    check(name, { reload: await reload(context), holds: await blocksIn(context, "t:round", SEEN) })
  }
})

const FORMAT = 129
const overlay = (directory: string, more: object) => ({ directory, ...more })

test("data pack: packs above packs, overlays and filters", async (context) => {
  const { scene, server, check } = context
  await scene.place({ "0 0 0": "stone" })
  const meta = (more: object) => ({ pack: { description: "", min_format: FORMAT, max_format: FORMAT }, ...more })
  const each = (names: string[], content: unknown, root = "") => Object.fromEntries(names.map((name) => [`${root}data/${name.replace(":", "/tags/block/")}.json`, content]))
  const hidden = ["a:x", "a:y", "b:x", "b:y", "c:x"]
  const packs: Record<string, Pack> = {
    "1-low": {
      ...each(["m:added", "m:replaced", ...hidden], tag(["stone"])),
    },
    "2-high": {
      "pack.mcmeta": meta({ filter: { block: [{ namespace: "^a$", path: "/x\\.json$" }, { namespace: "^b$", path: "/y\\.json$" }] } }),
      ...each(["m:added", "a:x"], tag(["dirt"])),
      ...each(["m:replaced"], tag(["dirt"], { replace: true })),
    },
    "3-overlays": {
      "pack.mcmeta": meta({
        overlays: {
          entries: [
            overlay("now", { min_format: FORMAT, max_format: FORMAT }),
            overlay("later", { min_format: FORMAT + 1, max_format: FORMAT + 9 }),
            overlay("last", { min_format: FORMAT, max_format: FORMAT + 9 }),
          ],
        },
      }),
      ...each(["o:base", "o:now", "o:later", "o:last"], tag(["stone"])),
      ...each(["o:now", "o:last"], tag(["dirt"]), "now/"),
      ...each(["o:later"], tag(["dirt"]), "later/"),
      ...each(["o:last"], tag(["bricks"]), "last/"),
    },
    "4-too-new": { "pack.mcmeta": { pack: { description: "", min_format: FORMAT + 5, max_format: FORMAT + 5 } }, ...each(["v:new"], tag(["stone"])) },
    "5-no-description": { "pack.mcmeta": { pack: { min_format: FORMAT, max_format: FORMAT } }, ...each(["v:no_description"], tag(["stone"])) },
    "6-no-version": { "pack.mcmeta": { pack: { description: "" } }, ...each(["v:no_version"], tag(["stone"])) },
    "7-old": { "pack.mcmeta": { pack: { description: "", pack_format: 48 } }, ...each(["v:old"], tag(["stone"])) },
  }
  for (const [name, files] of Object.entries(packs)) await server.addPack(name, files)
  const seen: Record<string, string> = { reload: await reload(context) }
  const names = ["m:added", "m:replaced", ...hidden, "o:base", "o:now", "o:later", "o:last", "v:new", "v:no_description", "v:no_version", "v:old"]
  for (const name of names) seen[name] = await blocksIn(context, name, SEEN)
  check("holds", seen)
})

const RECIPES = ["r:good", "r:other"]
const NEW_SHAPE = { type: "crafting_shapeless", ingredients: ["dirt"], result: { id: "diamond" } }

const withRecipes = (block: string, recipes: Pack): Pack => ({
  "data/r/tags/block/changing.json": tag([block]),
  "data/r/function/say.mcfunction": `setblock 0 90 0 ${block}`,
  "data/r/recipe/good.json": NEW_SHAPE,
  ...recipes,
})

/** Reloads with each of these packs, and looks after each what counts. */
async function reloads(context: Context, steps: Record<string, Pack>): Promise<void> {
  const { scene, player, server, step, check } = context
  await scene.place({ "0 0 0": "stone" })
  const look = async (name: string, reloaded: string) => {
    const before = player.messages().length
    await player.command("function r:say")
    for (const recipe of RECIPES) await player.command(`recipe give @s ${recipe}`)
    await step()
    const refused = player.messages().slice(before).join("\n")
    check(name, {
      reload: reloaded,
      tag: await blocksIn(context, "r:changing", SEEN),
      function: player.block("-1 26 -1"),
      recipes: RECIPES.filter((recipe) => !refused.includes(`Can't find element '${recipe}'`)).join(" "),
    })
  }
  for (const [name, files] of Object.entries(steps)) {
    await server.addPack("changing", files)
    await look(name, await reload(context))
  }
}

test("data pack: a reload with one broken file", (context) =>
  reloads(context, {
    "at first": withRecipes("stone", { "data/r/recipe/other.json": NEW_SHAPE }),
    "with a broken recipe": withRecipes("dirt", { "data/r/recipe/other.json": { type: "crafting_shapeless" } }),
    "with a broken loot table": withRecipes("bricks", { "data/r/loot_table/broken.json": { pools: 3 } }),
    "with a broken function": withRecipes("clay", { "data/r/function/broken.mcfunction": "no_such_command" }),
  }))

test("data pack: a reload with a broken damage type", (context) =>
  reloads(context, {
    "at first": withRecipes("clay", { "data/r/recipe/other.json": NEW_SHAPE }),
    "with a broken damage type": withRecipes("stone", { "data/r/damage_type/broken.json": {} }),
  }))
