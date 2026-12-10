/**
 * Compares a layout tree from the NSH side with the reference tree of the
 * same state and says, one line each, what the NSH side does differently:
 * "button "Send" [ChatInput]: x +6 px", "text "Projects": font 13 instead of
 * 14", "text "Projects": color #8a8a8aff not from token --muted-foreground".
 * Both trees have the shape DOCUMENTATION.md describes (*The tree*).
 */

export const TOLERANCE = Object.freeze({
  // Geometry is exact to a device pixel at DPR 2 and rounding on either side.
  boxPx: 1,
  // Text extents: Chrome and CoreText place the same glyphs with different
  // rounding and shaping; see DOCUMENTATION.md (*Why text width has a tolerance*).
  textPx: 1,
  textRatio: 0.035,
  lineHeightPx: 0.5,
  fontSizePx: 0.01,
  letterSpacingPx: 0.05,
  radiusPx: 0.5,
  paddingPx: 1,
  opacity: 0.001,
})

const box = (bounds) => (Array.isArray(bounds) ? bounds : [bounds.x, bounds.y, bounds.width, bounds.height])
const firstFamily = (family) => family?.split(",")[0].replace(/["']/g, "").trim()

/**
 * A tree in the shape this file compares (`oc-layout/1`). The unit dumps of
 * packages/nsh are taken as they are: the React one (`units/<unit>/react.*.layout.json`,
 * nodes by test id relative to the fixture, text on the node) and the NSH one
 * (`tools/layout-dump`, every view, text views with `text.text`, the fixture
 * as the node with test id `fixture`).
 */
export const normalizeTree = (tree) => {
  if (!Array.isArray(tree.nodes)) throw new Error("Not a layout tree: no nodes")
  // Bounds as [x, y, width, height] are this shape already; the unit dumps write { x, y, width, height }.
  if (tree.format === "oc-layout/1" || tree.nodes.every((node) => Array.isArray(node.bounds))) return tree
  const style = (node) => {
    const result = {}
    if (node.background) result.background = node.background
    if (node.border?.width) result.border = { widths: [node.border.width, node.border.width, node.border.width, node.border.width], color: node.border.color }
    if (node.padding) result.padding = [null, node.padding.right ?? null, null, node.padding.left ?? null]
    return result
  }
  const convert = (node, id, parent) => {
    const converted = { id, parent, kind: node.kind, bounds: box(node.bounds) }
    if (node.testID) converted.testID = node.testID
    if (node.radius) converted.corners = [node.radius, node.radius, node.radius, node.radius]
    if (node.hidden) converted.hidden = true
    if (node.effectiveOpacity !== undefined && node.effectiveOpacity < 1) converted.effectiveOpacity = node.effectiveOpacity
    const painted = style(node)
    if (Object.keys(painted).length) converted.style = painted
    // The React unit dump keeps a node's text and its extent on the node; the NSH one in a text view.
    if (node.textBounds && node.text && node.text.text === undefined) {
      converted.text = { content: node.text, box: box(node.textBounds ?? node.bounds), color: node.color, font: { ...node.font, family: firstFamily(node.font?.family) } }
    } else if (node.text?.text) {
      // A dump that measures the glyphs (the GTK dump) gives their extent beside the text view's box.
      converted.text = { content: node.text.text, color: node.text.color, font: { size: node.text.fontSize, weight: node.text.fontWeight, lineHeight: node.text.lineHeight } }
      if (node.textBounds) converted.text.box = box(node.textBounds)
    }
    return converted
  }
  if (tree.root && !tree.nodes.some((node) => node.parent !== undefined)) {
    // The React unit dump: nodes relative to the fixture, which is the root.
    return { format: "oc-layout/1", source: tree.source, nodes: [{ id: 0, parent: null, kind: "Root", bounds: [0, 0, tree.root.width, tree.root.height] }, ...tree.nodes.map((node, index) => convert(node, index + 1, 0))] }
  }
  const fixture = tree.nodes.find((node) => node.testID === "fixture")
  // tools/layout-dump reports no borders or padding: absent there is unknown, not none.
  const normalized = { format: "oc-layout/1", source: tree.source, unreported: ["border", "padding"], nodes: tree.nodes.map((node) => convert(node, node.id, node.parent)) }
  if (fixture) normalized.crop = { bounds: box(fixture.bounds) }
  return normalized
}

const round = (value) => Math.round(value * 100) / 100
const signed = (value) => `${value > 0 ? "+" : ""}${round(value)}`
const short = (text, length = 40) => (text.length > length ? `${text.slice(0, length - 1)}…` : text)
const fileName = (file) => file?.split("/").pop() ?? null

const rootOf = (tree) => tree.nodes.find((node) => node.parent === null || node.parent === undefined) ?? null

/** Comparable facets of a tree's nodes: controls (by testID or role and name) and texts. */
const facets = (tree, absolute, widthPx, skip) => {
  const root = rootOf(tree)
  const [ox, oy] = absolute ? [0, 0] : (tree.crop?.bounds ?? root?.bounds ?? [0, 0])
  const owners = new Map((tree.owners ?? []).map((owner) => [owner.id, owner]))
  const byId = new Map(tree.nodes.map((node) => [node.id, node]))
  // The nearest node with a test id that holds a text (itself in the React unit dump): the text's identity
  // beside its content, so a text repeated in several places pairs with the one in the same place.
  const holder = (node) => {
    for (let at = node, depth = 0; at && depth < 1000; at = byId.get(at.parent), depth += 1) {
      if (at === root || at.testID === "fixture") return null
      if (at.testID) return at.testID
    }
    return null
  }
  const shift = ([x, y, width, height]) => [round(x - ox), round(y - oy), width, height]
  const controls = []
  const texts = []
  for (const node of tree.nodes) {
    // The fixture is the origin of a unit's dumps, not one of its nodes.
    if (node === root || node.testID === "fixture") continue
    if (node.testID && skip?.test(node.testID)) continue
    // The nearest owner outside the shared primitives (components/ui) is the one a writer ports.
    const chain = (node.chain ?? (node.owner === undefined ? [] : [node.owner])).map((id) => owners.get(id)).filter(Boolean)
    const author = chain.find((owner) => !owner.file?.includes("/components/ui/")) ?? chain[0]
    const via = chain[0] && chain[0] !== author ? ` via ${chain[0].component}` : ""
    const where = author ? ` [${author.component}${author.file ? ` ${fileName(author.file)}` : ""}${via}]` : ""
    const role = node.role ? String(node.role).toLowerCase() : null
    if (node.testID || (role && node.name)) {
      const key = node.testID ? `id:${node.testID}` : `${role}[${node.name}]`
      controls.push({ node, widthPx, key, bounds: shift(node.bounds), label: `${node.testID ? `#${node.testID}` : `${role} "${short(node.name)}"`}${where}` })
    }
    const content = node.text?.content?.replace(/\s+/g, " ").trim()
    if (content) texts.push({ node, key: `text:${content}`, holder: holder(node), bounds: shift(node.text.box ?? node.bounds), label: `text "${short(content)}"${where}` })
  }
  return { controls, texts }
}

/**
 * Pairs facets with equal keys in tree order; the rest stay unmatched. Items
 * with a holder (texts) pair first with the item of the same key under the
 * same holder, then by key alone: two trees create repeated texts ("Line 1"
 * in every scroll section) in different orders, and only where they are
 * tells which is which.
 */
const pair = (left, right) => {
  const pairs = []
  const taken = new Set()
  const matched = new Set()
  const byHolder = new Map()
  for (const item of right) {
    if (!item.holder) continue
    const key = `${item.holder}\u0000${item.key}`
    if (!byHolder.has(key)) byHolder.set(key, [])
    byHolder.get(key).push(item)
  }
  for (const item of left) {
    if (!item.holder) continue
    const match = byHolder.get(`${item.holder}\u0000${item.key}`)?.shift()
    if (!match) continue
    pairs.push([item, match])
    matched.add(item)
    taken.add(match)
  }
  const queues = new Map()
  for (const item of right) {
    if (taken.has(item)) continue
    if (!queues.has(item.key)) queues.set(item.key, [])
    queues.get(item.key).push(item)
  }
  const missing = []
  for (const item of left) {
    if (matched.has(item)) continue
    const match = queues.get(item.key)?.shift()
    if (match) pairs.push([item, match])
    else missing.push(item)
  }
  const extra = [...queues.values()].flat()
  return { pairs, missing, extra }
}

const tokenList = (value) => (Array.isArray(value) ? value : value ? [value] : [])

// Many tokens share a value; the shortest names are the general ones (--foreground before --markdown-bold).
const tokenNames = (tokens) => {
  const sorted = [...tokens].sort((a, b) => a.length - b.length || a.localeCompare(b))
  return sorted.length > 2 ? `${sorted.slice(0, 2).join(" ")} (+${sorted.length - 2} with that value)` : sorted.join(" ")
}

/**
 * A color as the reference reads it: painted on a canvas, which keeps it
 * premultiplied in 8 bits, and read back. A translucent color loses
 * precision on the way (`#f7f6f44d` reads `#f8f5f54d`), so a value is
 * compared as the canvas would store it; an opaque one is unchanged.
 */
export const asCanvasStores = (hex) => {
  const match = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(hex ?? "")
  if (!match) return hex?.toLowerCase() ?? null
  const alpha = match[2] === undefined ? 255 : Number.parseInt(match[2], 16)
  if (alpha === 255) return `#${match[1].toLowerCase()}ff`
  if (alpha === 0) return "#00000000"
  const channel = (index) => {
    const premultiplied = Math.round((Number.parseInt(match[1].slice(index * 2, index * 2 + 2), 16) * alpha) / 255)
    return Math.min(255, Math.round((premultiplied * 255) / alpha)).toString(16).padStart(2, "0")
  }
  return `#${channel(0)}${channel(1)}${channel(2)}${alpha.toString(16).padStart(2, "0")}`
}

/**
 * A color hint, or null when the NSH color is right: by token when the NSH
 * side names its token, else by value against the reference's.
 */
const colorHint = (what, reference, referenceTokens, nsh, nshTokens) => {
  if (!reference && !nsh) return null
  const expected = tokenList(referenceTokens)
  const named = tokenList(nshTokens)
  if (named.length && expected.length) {
    if (named.some((token) => expected.includes(token))) return null
    return `${what} token ${named.join(" ")} instead of ${tokenNames(expected)}`
  }
  if (!nsh) return `no ${what}; reference has ${reference}${expected.length ? ` (${tokenNames(expected)})` : ""}`
  if (!reference) return `${what} ${nsh}; reference has none`
  if (asCanvasStores(nsh) === asCanvasStores(reference)) return null
  return expected.length ? `${what} ${nsh} not from token ${tokenNames(expected)}, ${reference}` : `${what} ${nsh} instead of ${reference}`
}

const geometry = (hints, reference, nsh, tolerance) => {
  for (const [index, axis] of ["x", "y", "width", "height"].entries()) {
    const delta = nsh.bounds[index] - reference.bounds[index]
    const allowed = tolerance(axis, reference.bounds[index])
    if (Math.abs(delta) > allowed) hints.push(`${axis === "width" ? "w" : axis === "height" ? "h" : axis === "y" && !reference.bounds[3] ? "middle y" : axis} ${signed(delta)} px`)
  }
}

const compareControl = (reference, nsh, unreported) => {
  const hints = []
  geometry(hints, reference, nsh, (axis) => (axis === "width" ? reference.widthPx : TOLERANCE.boxPx))
  if (nsh.node.hidden && !reference.node.hidden) hints.push("hidden")
  const opacityA = reference.node.effectiveOpacity ?? 1
  const opacityB = nsh.node.effectiveOpacity ?? 1
  if (Math.abs(opacityA - opacityB) > TOLERANCE.opacity) hints.push(`opacity ${round(opacityB)} instead of ${round(opacityA)}`)
  const a = reference.node.style ?? {}
  const b = nsh.node.style ?? {}
  const background = colorHint("background", a.background, a.backgroundTokens, b.background, b.backgroundTokens ?? b.backgroundToken)
  if (background) hints.push(background)
  const borderA = a.border?.widths?.some(Boolean) ? a.border : null
  const borderB = b.border?.widths?.some(Boolean) ? b.border : null
  if ((borderA || borderB) && !unreported.has("border")) {
    const widths = (border) => (border?.widths ?? [0, 0, 0, 0]).join(" ")
    if (widths(borderA) !== widths(borderB)) hints.push(`border ${widths(borderB)} instead of ${widths(borderA)}`)
    const border = colorHint("border color", borderA?.color, borderA?.colorTokens, borderB?.color, borderB?.colorTokens ?? borderB?.colorToken)
    if (border && borderA && borderB) hints.push(border)
  }
  const corners = (node) => node.corners ?? [0, 0, 0, 0]
  if (corners(reference.node).some((radius, index) => Math.abs(radius - corners(nsh.node)[index]) > TOLERANCE.radiusPx)) hints.push(`radius ${corners(nsh.node).join(" ")} instead of ${corners(reference.node).join(" ")}`)
  // A side that knows only some sides of its padding (the unit dumps: left and right) compares those.
  if (a.padding && b.padding && !unreported.has("padding") && a.padding.some((value, index) => value !== null && b.padding[index] !== null && Math.abs(value - b.padding[index]) > TOLERANCE.paddingPx)) hints.push(`padding ${b.padding.map((value) => value ?? "?").join(" ")} instead of ${a.padding.map((value) => value ?? "?").join(" ")}`)
  return hints
}

const family = (font) => font.family?.replace(/["']/g, "").trim().toLowerCase()

/** Font hints, `prefix` naming a run when the text has several. */
const fontHints = (hints, fontA = {}, fontB = {}, prefix = "") => {
  if (fontA.size !== undefined && fontB.size !== undefined && Math.abs(fontA.size - fontB.size) > TOLERANCE.fontSizePx) hints.push(`${prefix}font ${fontB.size} instead of ${fontA.size}`)
  if (fontA.weight !== undefined && fontB.weight !== undefined && fontA.weight !== fontB.weight) hints.push(`${prefix}weight ${fontB.weight} instead of ${fontA.weight}`)
  if (family(fontA) && family(fontB) && family(fontA) !== family(fontB)) hints.push(`${prefix}font family ${fontB.family} instead of ${fontA.family}`)
  if ((fontA.features ?? "") !== (fontB.features ?? "")) hints.push(`${prefix}font features ${fontB.features ?? "none"} instead of ${fontA.features ?? "none"}`)
}

const compareText = (reference, nsh) => {
  const hints = []
  const a = reference.node.text
  const b = nsh.node.text
  // A partial text is an element's own text beside children that paint: its extent is not the text's.
  const partial = a.partial || b.partial
  // Vertically a text is compared by its middle: one side may give the glyphs' extent and the
  // other the line box around them, which adds the same leading above and below.
  const middle = (item) => [item.bounds[0], item.bounds[1] + item.bounds[3] / 2, item.bounds[2], 0]
  geometry(hints, { bounds: middle(reference) }, { bounds: middle(nsh) }, (axis, value) => (axis === "width" ? (partial ? Infinity : Math.max(TOLERANCE.textPx, value * TOLERANCE.textRatio)) : TOLERANCE.textPx))
  const fontA = a.font ?? {}
  const fontB = b.font ?? {}
  fontHints(hints, fontA, fontB)
  if (fontA.lineHeight && fontB.lineHeight && Math.abs(fontA.lineHeight - fontB.lineHeight) > TOLERANCE.lineHeightPx) hints.push(`line height ${fontB.lineHeight} instead of ${fontA.lineHeight}`)
  if (Math.abs((fontA.letterSpacing ?? 0) - (fontB.letterSpacing ?? 0)) > TOLERANCE.letterSpacingPx) hints.push(`letter spacing ${fontB.letterSpacing ?? 0} instead of ${fontA.letterSpacing ?? 0}`)
  if (a.lines && b.lines && a.lines !== b.lines) hints.push(`${b.lines} lines instead of ${a.lines}`)
  const color = colorHint("color", a.color, a.colorTokens, b.color, b.colorTokens ?? b.colorToken)
  if (color) hints.push(color)
  const runsA = a.runs ?? []
  const runsB = b.runs ?? []
  if (runsA.length > 1 || runsB.length > 1) {
    if (runsA.length !== runsB.length) hints.push(`${runsB.length || 1} styled runs instead of ${runsA.length || 1}`)
    else {
      for (const [index, run] of runsA.entries()) {
        const other = runsB[index]
        const prefix = `run "${short(run.content.trim(), 20)}": `
        fontHints(hints, run.font, other.font, prefix)
        const runColor = colorHint("color", run.color, run.colorTokens, other.color, other.colorTokens ?? other.colorToken)
        if (runColor) hints.push(prefix + runColor)
      }
    }
  }
  return hints
}

/**
 * Hints for everything the NSH tree does differently from the reference:
 * matched controls and texts compared, reference ones missing, NSH ones the
 * reference does not have. Positions are relative to each tree's root (the
 * crop for a crop) unless `absolute`.
 */
export const compareTrees = (referenceTree, nshTree, { absolute = false, widthPx = TOLERANCE.boxPx, skip } = {}) => {
  const reference = normalizeTree(referenceTree)
  const nsh = normalizeTree(nshTree)
  const unreported = new Set([...(reference.unreported ?? []), ...(nsh.unreported ?? [])])
  const left = facets(reference, absolute, widthPx, skip)
  const right = facets(nsh, absolute, widthPx, skip)
  const controls = pair(left.controls, right.controls)
  const texts = pair(left.texts, right.texts)
  const hints = []
  const at = (item) => item.bounds
  // `reference` and `nsh` are the two boxes a hint compares (a text's extent for a text), for triage.mjs.
  for (const [a, b] of controls.pairs) for (const hint of compareControl(a, b, unreported)) hints.push({ kind: "control", at: at(a), label: a.label, hint, reference: a.bounds, nsh: b.bounds })
  for (const [a, b] of texts.pairs) for (const hint of compareText(a, b)) hints.push({ kind: "text", at: at(a), label: a.label, hint, reference: a.bounds, nsh: b.bounds })
  for (const item of [...controls.missing, ...texts.missing]) hints.push({ kind: "missing", at: at(item), label: item.label, hint: `missing in NSH (reference at ${at(item).slice(0, 2).join(",")}, ${at(item)[2]}×${at(item)[3]})`, reference: item.bounds, nsh: null })
  for (const item of [...controls.extra, ...texts.extra]) hints.push({ kind: "extra", at: at(item), label: item.label, hint: `not in the reference (NSH at ${at(item).slice(0, 2).join(",")})`, reference: null, nsh: item.bounds })
  hints.sort((a, b) => a.at[1] - b.at[1] || a.at[0] - b.at[0])
  return {
    matched: { controls: controls.pairs.length, texts: texts.pairs.length },
    reference: { controls: left.controls.length, texts: left.texts.length },
    nsh: { controls: right.controls.length, texts: right.texts.length },
    tolerance: { ...TOLERANCE, widthPx },
    hints,
  }
}

export const formatHints = (result) => {
  const lines = result.hints.map(({ label, hint }) => `${label}: ${hint}`)
  lines.push(`${result.hints.length} hints; matched ${result.matched.controls} of ${result.reference.controls} controls and ${result.matched.texts} of ${result.reference.texts} texts`)
  return lines.join("\n")
}
