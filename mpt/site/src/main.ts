import "./style.css"
import { h, listenToKeys, render, shell, showScreen, treeView } from "@mpt/viewer/embed"
import type { Results } from "../shared/results.ts"
import { type Address, readAddress, withoutTest, writeAddress } from "./address.ts"
import { loadDetail, loadResults, loadSource } from "./data.ts"
import { overview } from "./overview.ts"
import { type Scenes, scenes } from "./scenes.ts"
import { chooseServers, source, testHeader } from "./test-page.ts"
import { filters, matching, serverChoice, treeRows } from "./tests.ts"

const TITLE = "Minecraft servers compared"

let results: Results
let address = readAddress(location.search)
const closed = new Set<string>()

// ---- Page

const search = h("input", { type: "search", id: "search", placeholder: "Search tests", "aria-label": "Search tests", autocomplete: "off", spellcheck: "false" })
const choice = h("div", { class: "row" })
const filterBar = h("nav", { class: "filters", "aria-label": "Which tests to show" })
const nothing = h("p", { class: "panel note", hidden: true }, "No test matches. ", h("a", { href: "./" }, "Show all tests"))
const tree = treeView({
  open: (id) => openTest(id),
  toggle(key, expanded) {
    closed[expanded ? "delete" : "add"](key)
    showTree()
  },
})
const sample = h("span", { class: "sample", hidden: true }, "Made-up sample data")
const help = helpDialog()
const side = h("aside", {},
  h("header", { class: "side-bar" }, h("h1", {}, h("a", { href: "./" }, "MPT results")), sample, h("button", { class: "quiet", onclick: () => help.showModal() }, "Keys")),
  h("div", { class: "tools" }, choice, filterBar),
  nothing, tree.element)

const summary = h("section", { class: "overview", "aria-label": "All servers" })
const header = h("header", { class: "test-header" })
const problem = h("p", { class: "panel problem", role: "alert", hidden: true })
const testView = h("div", { class: "test-view", hidden: true }, header)
document.body.append(...shell(side, h("main", {}, summary, testView, problem)), help)

let stage: Scenes | undefined

function navigate(next: Address, replace = false) {
  history[replace ? "replaceState" : "pushState"](null, "", writeAddress(next))
  address = next
  show()
}

const openTest = (test: string) => navigate({ ...withoutTest(address), test })
const back = () => navigate(withoutTest(address))

function show() {
  if (document.activeElement !== search) search.value = address.text
  render(choice, search, serverChoice(results, address))
  render(filterBar, filters(results, address))
  showTree()
  const open = address.test !== undefined
  summary.hidden = open
  testView.hidden = !open
  problem.hidden = true
  showScreen(open ? "detail" : "tests")
  if (open) return void showTest()
  stage?.pause()
  document.title = TITLE
  render(summary, overview(results, address, openTest))
}

function showTree() {
  const files = matching(results, address)
  nothing.hidden = files.length > 0
  tree.show(results.servers.map(({ name }) => name), treeRows(results, files, closed), address.test)
}

let turn = 0

async function showTest() {
  const mine = ++turn
  const file = results.files.find(({ tests }) => tests.some(({ id }) => id === address.test))
  const test = file?.tests.find(({ id }) => id === address.test)
  if (!file || !test) return fail("This test is not in these results. It may have been renamed.")
  document.title = `${test.name}, ${TITLE}`
  const chosen = chooseServers(results, test, address)
  render(header, testHeader(results, test, file, address, chosen.left, back))
  try {
    const detail = await loadDetail(test.id)
    if (mine !== turn) return
    if (!stage) {
      stage = scenes((tick) => {
        if (address.test === undefined || address.tick === tick) return
        address = { ...address, tick }
        saveTick()
      })
      testView.append(...stage.elements)
    }
    stage.show(results, test, detail, { ...chosen, tick: address.tick })
    const text = detail.source && await loadSource(detail.source)
    if (mine !== turn) return
    render(stage.source, text ? source(detail, text) : h("p", { class: "note" }, `The source of ${detail.file} is not part of these results.`))
    stage.markStep()
  } catch (error) {
    if (mine === turn) fail(`This test could not be loaded: ${(error as Error).message}`)
  }
}

function fail(message: string) {
  testView.hidden = true
  summary.hidden = true
  render(problem, message, " ", h("a", { href: writeAddress(withoutTest(address)) }, "All results"))
  problem.hidden = false
}

/** Browsers refuse many changes of the address in a short time, and playing changes the tick all the time. */
let saving: ReturnType<typeof setTimeout> | undefined
function saveTick() {
  clearTimeout(saving)
  saving = setTimeout(() => address.test !== undefined && history.replaceState(null, "", writeAddress(address)), 300)
}

// ---- What a person can do

document.addEventListener("click", (event) => {
  const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]")
  if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return
  const url = new URL(link.href)
  if (url.origin !== location.origin || url.pathname !== new URL(document.baseURI).pathname) return
  event.preventDefault()
  navigate(readAddress(url.search))
})

document.addEventListener("change", ({ target }) => {
  if (!(target instanceof HTMLSelectElement)) return
  const pane = (name: string) => document.querySelector<HTMLSelectElement>(`select[name=${name}]`)?.value
  if (target.name === "on") navigate({ ...address, server: target.value || undefined })
  if (target.name === "server" || target.name === "with") navigate({ ...address, left: pane("server"), right: pane("with") })
})

search.addEventListener("input", () => navigate({ ...address, text: search.value }, true))

function step(direction: 1 | -1) {
  const visible = matching(results, address).flatMap(({ tests }) => tests)
  const index = visible.findIndex(({ id }) => id === address.test)
  const next = visible[index < 0 ? 0 : index + direction]
  if (next) openTest(next.id)
}

function toggleTheme() {
  const theme = document.documentElement.dataset.theme === "light" ? "dark" : "light"
  document.documentElement.dataset.theme = theme
  localStorage.setItem("theme", theme)
  stage?.themeChanged()
}

function helpDialog(): HTMLDialogElement {
  const keys: [string, string][] = [
    ["Up, Down", "Previous or next step, or test"],
    ["J, K", "Next or previous test"],
    ["/", "Search tests"],
    ["Esc", "Back to all servers"],
    ["Space", "Play or pause"],
    ["Left, Right", "One tick back or forward"],
    ["Shift + Left, Right", "Previous or next change"],
    ["C", "Before or after the step"],
    ["X", "Go to the first difference"],
    ["E", "Switch between actual and expected"],
    ["1 to 5", "Changes, expected, signals, source, log"],
    ["W, A, S, D, +, -, F", "Turn, zoom, show the whole scene"],
    ["B", "Textures or coloured shapes"],
    ["T", "Light or dark theme"],
  ]
  const dialog: HTMLDialogElement = h("dialog", { "aria-labelledby": "keys" }, h("h2", { id: "keys" }, "Keyboard shortcuts"),
    h("dl", {}, keys.flatMap(([key, meaning]) => [h("dt", {}, key), h("dd", {}, meaning)])),
    h("button", { onclick: () => dialog.close() }, "Close"))
  return dialog
}

// ---- Start

if (localStorage.getItem("theme") === "light") document.documentElement.dataset.theme = "light"

try {
  results = await loadResults()
  sample.hidden = !results.sample
  show()
  addEventListener("popstate", () => {
    address = readAddress(location.search)
    show()
  })
  const inScene = [" ", "ArrowLeft", "ArrowRight", "Shift+ArrowLeft", "Shift+ArrowRight", "Home", "End", "x", "e", "w", "a", "s", "d", "+", "=", "-", "f", "b", "c", "1", "2", "3", "4", "5"]
  listenToKeys({
    ...Object.fromEntries(inScene.map((key) => [key, () => address.test !== undefined && stage?.keys[key]?.()])),
    ...Object.fromEntries(["ArrowDown", "ArrowUp"].map((key) => [key, () => (address.test === undefined ? tree.focus() : stage?.keys[key]?.())])),
    j: () => step(1),
    k: () => step(-1),
    t: toggleTheme,
    "/": () => search.focus(),
    "?": () => help.showModal(),
    Escape() {
      if (address.test !== undefined) back()
      tree.focus()
    },
  }, () => help.open)
} catch (error) {
  problem.textContent = `The results could not be loaded: ${(error as Error).message}`
  problem.hidden = false
}
