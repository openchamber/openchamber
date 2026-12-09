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
})

const round = (value) => Math.round(value * 100) / 100
const signed = (value) => `${value > 0 ? "+" : ""}${round(value)}`
const short = (text, length = 40) => (text.length > length ? `${text.slice(0, length - 1)}…` : text)
const fileName = (file) => file?.split("/").pop() ?? null

const rootOf = (tree) => tree.nodes.find((node) => node.parent === null || node.parent === undefined) ?? null

/** Comparable facets of a tree's nodes: controls (by testID or role and name) and texts. */
const facets = (tree, absolute) => {
  const root = rootOf(tree)
  const [ox, oy] = absolute || !root ? [0, 0] : (tree.crop?.bounds ?? root.bounds)
  const owners = new Map((tree.owners ?? []).map((owner) => [owner.id, owner]))
  const shift = ([x, y, width, height]) => [round(x - ox), round(y - oy), width, height]
  const controls = []
  const texts = []
  for (const node of tree.nodes) {
    if (node === root) continue
    // The nearest owner outside the shared primitives (components/ui) is the one a writer ports.
    const chain = (node.chain ?? (node.owner === undefined ? [] : [node.owner])).map((id) => owners.get(id)).filter(Boolean)
    const author = chain.find((owner) => !owner.file?.includes("/components/ui/")) ?? chain[0]
    const via = chain[0] && chain[0] !== author ? ` via ${chain[0].component}` : ""
    const where = author ? ` [${author.component}${author.file ? ` ${fileName(author.file)}` : ""}${via}]` : ""
    const role = node.role ? String(node.role).toLowerCase() : null
    if (node.testID || (role && node.name)) {
      const key = node.testID ? `id:${node.testID}` : `${role}[${node.name}]`
      controls.push({ node, key, bounds: shift(node.bounds), label: `${node.testID ? `#${node.testID}` : `${role} "${short(node.name)}"`}${where}` })
    }
    const content = node.text?.content?.replace(/\s+/g, " ").trim()
    if (content) texts.push({ node, key: `text:${content}`, bounds: shift(node.text.box ?? node.bounds), label: `text "${short(content)}"${where}` })
  }
  return { controls, texts }
}

/** Pairs facets with equal keys in tree order; the rest stay unmatched. */
const pair = (left, right) => {
  const queues = new Map()
  for (const item of right) {
    if (!queues.has(item.key)) queues.set(item.key, [])
    queues.get(item.key).push(item)
  }
  const pairs = []
  const missing = []
  for (const item of left) {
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
  if (nsh.toLowerCase() === reference.toLowerCase()) return null
  return expected.length ? `${what} ${nsh} not from token ${tokenNames(expected)}, ${reference}` : `${what} ${nsh} instead of ${reference}`
}

const geometry = (hints, reference, nsh, tolerance) => {
  for (const [index, axis] of ["x", "y", "width", "height"].entries()) {
    const delta = nsh.bounds[index] - reference.bounds[index]
    const allowed = tolerance(axis, reference.bounds[index])
    if (Math.abs(delta) > allowed) hints.push(`${axis === "width" ? "w" : axis === "height" ? "h" : axis} ${signed(delta)} px`)
  }
}

const compareControl = (reference, nsh) => {
  const hints = []
  geometry(hints, reference, nsh, () => TOLERANCE.boxPx)
  const a = reference.node.style ?? {}
  const b = nsh.node.style ?? {}
  const background = colorHint("background", a.background, a.backgroundTokens, b.background, b.backgroundTokens ?? b.backgroundToken)
  if (background) hints.push(background)
  const borderA = a.border?.widths?.some(Boolean) ? a.border : null
  const borderB = b.border?.widths?.some(Boolean) ? b.border : null
  if (borderA || borderB) {
    const widths = (border) => (border?.widths ?? [0, 0, 0, 0]).join(" ")
    if (widths(borderA) !== widths(borderB)) hints.push(`border ${widths(borderB)} instead of ${widths(borderA)}`)
    const border = colorHint("border color", borderA?.color, borderA?.colorTokens, borderB?.color, borderB?.colorTokens ?? borderB?.colorToken)
    if (border && borderA && borderB) hints.push(border)
  }
  const corners = (node) => node.corners ?? [0, 0, 0, 0]
  if (corners(reference.node).some((radius, index) => Math.abs(radius - corners(nsh.node)[index]) > TOLERANCE.radiusPx)) hints.push(`radius ${corners(nsh.node).join(" ")} instead of ${corners(reference.node).join(" ")}`)
  if (a.padding && b.padding && a.padding.some((value, index) => Math.abs(value - b.padding[index]) > TOLERANCE.paddingPx)) hints.push(`padding ${b.padding.join(" ")} instead of ${a.padding.join(" ")}`)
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
  geometry(hints, reference, nsh, (axis, value) => (axis === "width" ? (partial ? Infinity : Math.max(TOLERANCE.textPx, value * TOLERANCE.textRatio)) : TOLERANCE.textPx))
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
export const compareTrees = (reference, nsh, { absolute = false } = {}) => {
  const left = facets(reference, absolute)
  const right = facets(nsh, absolute)
  const controls = pair(left.controls, right.controls)
  const texts = pair(left.texts, right.texts)
  const hints = []
  const at = (item) => item.bounds
  for (const [a, b] of controls.pairs) for (const hint of compareControl(a, b)) hints.push({ kind: "control", at: at(a), label: a.label, hint })
  for (const [a, b] of texts.pairs) for (const hint of compareText(a, b)) hints.push({ kind: "text", at: at(a), label: a.label, hint })
  for (const item of [...controls.missing, ...texts.missing]) hints.push({ kind: "missing", at: at(item), label: item.label, hint: `missing in NSH (reference at ${at(item).slice(0, 2).join(",")}, ${at(item)[2]}×${at(item)[3]})` })
  for (const item of [...controls.extra, ...texts.extra]) hints.push({ kind: "extra", at: at(item), label: item.label, hint: `not in the reference (NSH at ${at(item).slice(0, 2).join(",")})` })
  hints.sort((a, b) => a.at[1] - b.at[1] || a.at[0] - b.at[0])
  return {
    matched: { controls: controls.pairs.length, texts: texts.pairs.length },
    reference: { controls: left.controls.length, texts: left.texts.length },
    nsh: { controls: right.controls.length, texts: right.texts.length },
    tolerance: TOLERANCE,
    hints,
  }
}

export const formatHints = (result) => {
  const lines = result.hints.map(({ label, hint }) => `${label}: ${hint}`)
  lines.push(`${result.hints.length} hints; matched ${result.matched.controls} of ${result.reference.controls} controls and ${result.matched.texts} of ${result.reference.texts} texts`)
  return lines.join("\n")
}
