import type { Results, TestDetail } from "../shared/results.ts"

async function load(path: string): Promise<Response> {
  const response = await fetch(new URL(`data/${path}`, document.baseURI))
  if (!response.ok) throw new Error(`data/${path} answered ${response.status}`)
  return response
}

export const loadResults = async (): Promise<Results> => (await load("results.json")).json()

const details = new Map<string, Promise<TestDetail>>()

export function loadDetail(id: string): Promise<TestDetail> {
  let detail = details.get(id)
  if (!detail) {
    detail = load(`tests/${id}.json`).then((response) => response.json())
    detail.catch(() => details.delete(id))
    details.set(id, detail)
  }
  return detail
}

export const loadSource = async (path: string): Promise<string> => (await load(path)).text()
