/**
 * One component's region of a read: picked in the cached tree, so a crop
 * needs no browser and no stand once the full read is cached.
 */

import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { ownerMap } from "./collect.mjs"
import { cropPng } from "./png.mjs"

const matcher = (pattern) => {
  const regex = /^\/(.+)\/([a-z]*)$/.exec(pattern)
  if (regex) {
    const compiled = new RegExp(regex[1], regex[2])
    return (value) => value !== undefined && value !== null && compiled.test(String(value))
  }
  return (value) => value === pattern
}

/**
 * Parses a crop selector: `owner=<component or file>` (a file matches by its
 * end, so `ChatInput.tsx` or `chat/ChatInput.tsx`), `ax=<role>[<name>]`
 * (either part may be left out), `text=<text>` or `testid=<id>`. Names and
 * texts take `/regex/flags`.
 */
export const parseSelector = (selector) => {
  const match = /^(owner|ax|text|testid)=(.+)$/.exec(selector)
  if (!match) throw new Error(`A crop selector is owner=<component or file>, ax=<role>[<name>], text=<text> or testid=<id>; got "${selector}"`)
  const [, kind, value] = match
  if (kind === "owner") return { kind, test: (owner) => owner.component === value || owner.file === value || Boolean(owner.file?.endsWith(`/${value}`)) }
  if (kind === "ax") {
    const parts = /^([\w-]*)(?:\[(.+)\])?$/.exec(value)
    if (!parts) throw new Error(`ax= takes <role>[<name>], got "${value}"`)
    const name = parts[2] ? matcher(parts[2]) : null
    return { kind, test: (node) => (!parts[1] || node.role === parts[1]) && (!name || name(node.name)) }
  }
  if (kind === "text") {
    const text = matcher(value)
    return { kind, test: (node) => text(node.text?.content) }
  }
  return { kind, test: (node) => node.testID === value }
}

/** The nodes and region a selector picks in `tree`: its `index`-th match in tree order. */
export const pickRegion = (tree, selector, index = 0) => {
  const parsed = parseSelector(selector)
  if (parsed.kind === "owner") {
    const owners = ownerMap(tree).filter(parsed.test)
    const owner = owners[index]
    if (!owner) throw new Error(`${owners.length} owners match ${selector}${owners.length ? `; --index takes 0 to ${owners.length - 1}` : ""}`)
    return { bounds: owner.bounds, nodes: new Set(tree.nodes.filter((node) => node.chain?.includes(owner.id)).map((node) => node.id)), matches: owners.length, label: `${owner.component} (${owner.file})` }
  }
  const found = tree.nodes.filter(parsed.test)
  const node = found[index]
  if (!node) throw new Error(`${found.length} nodes match ${selector}${found.length ? `; --index takes 0 to ${found.length - 1}` : ""}`)
  const nodes = new Set([node.id])
  for (const candidate of tree.nodes) if (nodes.has(candidate.parent)) nodes.add(candidate.id)
  return { bounds: node.bounds, nodes, matches: found.length, label: `${node.role ?? node.kind}${node.name ? ` "${node.name}"` : node.text ? ` "${node.text.content.slice(0, 40)}"` : ""}` }
}

/** The tree cut to `region`: a root at the region's box, the picked nodes under it. */
export const cropTree = (tree, region) => {
  const kept = tree.nodes.filter((node) => region.nodes.has(node.id))
  const ids = new Map(kept.map((node, position) => [node.id, position + 1]))
  const nodes = [{ id: 0, parent: null, kind: "Root", bounds: region.bounds }, ...kept.map((node) => ({ ...node, id: ids.get(node.id), parent: ids.get(node.parent) ?? 0 }))]
  const used = new Set(nodes.flatMap((node) => node.chain ?? []))
  return { ...tree, crop: { label: region.label, bounds: region.bounds }, owners: tree.owners.filter((owner) => used.has(owner.id)), nodes }
}

/**
 * Writes the crop of the read in `captureDir` into `crops/<selector>-<index>/`
 * once and returns its files.
 */
export const cropCapture = (captureDir, selector, index = 0) => {
  const name = `${selector.replace(/[^\w.@=-]+/g, "_").slice(0, 60)}-${createHash("sha256").update(selector).digest("hex").slice(0, 8)}-${index}`
  const dir = join(captureDir, "crops", name)
  const files = { dir, shot: join(dir, "shot.png"), tree: join(dir, "tree.json"), owners: join(dir, "owners.json") }
  if (existsSync(join(dir, "meta.json"))) return { ...files, ...JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")), cached: true }
  const tree = JSON.parse(readFileSync(join(captureDir, "tree.json"), "utf8"))
  const region = pickRegion(tree, selector, index)
  const cropped = cropTree(tree, region)
  const dpr = tree.viewport.dpr
  const staging = `${dir}.tmp-${process.pid}`
  rmSync(staging, { recursive: true, force: true })
  mkdirSync(staging, { recursive: true })
  const [x, y, width, height] = region.bounds
  writeFileSync(join(staging, "shot.png"), cropPng(readFileSync(join(captureDir, "shot.png")), [x * dpr, y * dpr, width * dpr, height * dpr]))
  writeFileSync(join(staging, "tree.json"), JSON.stringify(cropped))
  writeFileSync(join(staging, "owners.json"), JSON.stringify({ format: "oc-owners/1", crop: cropped.crop, owners: ownerMap(cropped) }, null, 1))
  const meta = { selector, index, label: region.label, bounds: region.bounds, matches: region.matches }
  writeFileSync(join(staging, "meta.json"), JSON.stringify(meta, null, 1))
  rmSync(dir, { recursive: true, force: true })
  renameSync(staging, dir)
  return { ...files, ...meta, cached: false }
}
