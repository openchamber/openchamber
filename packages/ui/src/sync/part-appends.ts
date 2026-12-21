import type { Part } from "@/lib/opencode/model"

const lineages = new WeakMap<Part | Part[], object>()

function inherit(previous: Part | Part[], next: Part | Part[]) {
  let key = lineages.get(previous)
  if (!key) {
    key = {}
    lineages.set(previous, key)
  }
  lineages.set(next, key)
}

export function markPartAppend(previous: Part[], next: Part[], index: number) {
  inherit(previous, next)
  if (next[index].type === "text") inherit(previous[index], next[index])
}

export function isPartAppend(previous: Part | Part[], next: Part | Part[]) {
  const key = lineages.get(previous)
  return key !== undefined && key === lineages.get(next)
}
