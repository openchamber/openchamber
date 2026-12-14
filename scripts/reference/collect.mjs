/**
 * Reads a page that has reached its state: a screenshot, the layout tree
 * (accessibility roles and names, bounds, text metrics, colors with the theme
 * tokens they come from) and the owner map (which component drew what).
 * The tree's shape is the one the NSH side dumps too; DOCUMENTATION.md
 * describes it.
 */

import { writeFileSync } from "node:fs"
import { join } from "node:path"

export const LAYOUT_FORMAT = "oc-layout/1"

// Roles that carry no meaning of their own; such a node is kept only for what it paints.
const PLAIN_ROLES = new Set(["generic", "none", "presentation", "StaticText", "InlineTextBox", "LineBreak", "RootWebArea", "paragraph", "group", "Section", "LayoutTable", "LayoutTableRow", "LayoutTableCell"])
const AX_STATES = ["focused", "disabled", "expanded", "checked", "selected", "pressed", "busy", "modal", "required", "invalid"]

/**
 * Tags the elements behind meaningful accessibility nodes in the page
 * (`globalThis.__ocRefAx`, element to its role, name, value and states),
 * without changing the DOM.
 */
const tagAccessibility = async (client) => {
  await client.send("Accessibility.enable")
  const { nodes } = await client.send("Accessibility.getFullAXTree")
  await client.send("Runtime.evaluate", { expression: "globalThis.__ocRefAx = new Map()" })
  const wanted = nodes.filter((node) => !node.ignored && node.backendDOMNodeId && (!PLAIN_ROLES.has(node.role?.value) || node.name?.value))
  await Promise.all(wanted.map(async (node) => {
    const resolved = await client.send("DOM.resolveNode", { backendNodeId: node.backendDOMNodeId }).catch(() => null)
    const objectId = resolved?.object?.objectId
    if (!objectId) return
    const states = (node.properties ?? []).filter((property) => AX_STATES.includes(property.name) && property.value?.value && property.value.value !== "false").map((property) => property.value.value === true ? property.name : `${property.name}=${property.value.value}`)
    const info = { role: node.role?.value ?? null, name: node.name?.value || null, value: node.value?.value ?? null, states }
    await client.send("Runtime.callFunctionOn", { objectId, functionDeclaration: "function (info) { if (this.nodeType === 1) globalThis.__ocRefAx.set(this, info) }", arguments: [{ value: info }] }).catch(() => undefined)
    await client.send("Runtime.releaseObject", { objectId }).catch(() => undefined)
  }))
  return wanted.length
}

/** The in-page walk over what the window shows. */
const collectExpression = (wholePage) => `(() => {
  const bottom = ${wholePage ? 'Math.max(innerHeight, document.documentElement.scrollHeight)' : 'innerHeight'}
  const ax = globalThis.__ocRefAx ?? new Map()
  const round = (value) => Math.round(value * 100) / 100
  const box = (rect) => [round(rect.x), round(rect.y), round(rect.width), round(rect.height)]

  // Colors as #rrggbbaa through a canvas, whatever space the CSS wrote them in.
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 1
  const paint = canvas.getContext("2d", { willReadFrequently: true })
  const hexCache = new Map()
  const hex = (value) => {
    if (!value || value === "transparent" || value === "rgba(0, 0, 0, 0)" || value === "none") return null
    if (hexCache.has(value)) return hexCache.get(value)
    paint.clearRect(0, 0, 1, 1)
    paint.fillStyle = "#00000000"
    paint.fillStyle = value
    paint.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data
    const result = a === 0 ? null : "#" + [r, g, b, a].map((n) => n.toString(16).padStart(2, "0")).join("")
    hexCache.set(value, result)
    return result
  }

  // The theme's color tokens: every custom property on the root that is a color.
  const tokens = {}
  const byColor = new Map()
  const host = document.createElement("div")
  host.style.cssText = "position:absolute;visibility:hidden;color:rgb(1, 2, 3)"
  const probe = document.createElement("span")
  host.append(probe)
  document.body.append(host)
  const rootStyle = getComputedStyle(document.documentElement)
  const customProperties = Array.from(rootStyle).filter((name) => name.startsWith("--")).sort()
  for (const name of customProperties) {
    probe.style.color = "var(" + name + ")"
    const resolved = getComputedStyle(probe).color
    if (resolved === "rgb(1, 2, 3)" && rootStyle.getPropertyValue(name).trim() !== "rgb(1, 2, 3)") continue
    const value = hex(resolved)
    if (!value) continue
    tokens[name] = value
    if (!byColor.has(value)) byColor.set(value, [])
    byColor.get(value).push(name)
  }
  host.remove()
  const tokensOf = (value) => value ? (byColor.get(value) ?? []).slice().sort() : []

  // Owners: the component whose render wrote an element's JSX, from React's
  // dev fibers. Which file defines each component is looked up afterwards
  // from the function itself (\`resolveOwnerFiles\`), so the page keeps the types.
  const owners = []
  const ownerIds = new Map()
  const types = []
  const typeIds = new Map()
  const fiberOf = (element) => {
    const key = Object.keys(element).find((name) => name.startsWith("__reactFiber$"))
    return key ? element[key] : null
  }
  const functionOf = (type) => typeof type === "function" ? type : typeof type?.render === "function" ? type.render : typeof type?.type === "function" ? type.type : null
  const nameOf = (type) => type?.displayName || functionOf(type)?.displayName || functionOf(type)?.name || "Anonymous"
  // DOM React did not render (CodeMirror's lines, a diff's shadow root) belongs to the element hosting it.
  const hostFiberOf = (element) => {
    for (let node = element; node; node = node.parentElement ?? node.getRootNode?.().host ?? null) {
      const fiber = fiberOf(node)
      if (fiber) return fiber
    }
    return null
  }
  const ownerChain = (element) => {
    const chain = []
    let owner = hostFiberOf(element)?._debugOwner
    while (owner && chain.length < 24) {
      const fn = functionOf(owner.type)
      if (fn) {
        let id = ownerIds.get(owner) ?? (owner.alternate ? ownerIds.get(owner.alternate) : undefined)
        if (id === undefined) {
          id = owners.length
          ownerIds.set(owner, id)
          if (!typeIds.has(fn)) { typeIds.set(fn, types.length); types.push(fn) }
          owners.push({ id, component: nameOf(owner.type), type: typeIds.get(fn) })
        }
        chain.push(id)
      }
      owner = owner._debugOwner
    }
    return chain
  }

  const PLAIN = ${JSON.stringify([...PLAIN_ROLES])}
  const INLINE = new Set(["SPAN", "B", "I", "EM", "STRONG", "CODE", "A", "SMALL", "SUB", "SUP", "MARK", "KBD", "ABBR", "S", "U", "BR", "WBR"])
  const SKIP = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "HEAD", "META", "LINK", "TITLE"])
  const px = (value) => { const number = parseFloat(value); return Number.isFinite(number) ? round(number) : 0 }
  const visible = (element, rect) => rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 && rect.top < bottom && rect.left < innerWidth
    && element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  // A text leaf holds only text and inline elements that paint nothing of their own.
  const textLeaf = (element) => {
    if (!element.firstChild) return false
    let hasText = false
    for (const node of element.querySelectorAll("*")) {
      if (!INLINE.has(node.tagName)) return false
      // A link or another control inside a sentence is a node of its own.
      const info = ax.get(node)
      if (info && (!PLAIN.includes(info.role) || info.name)) return false
      const style = getComputedStyle(node)
      if (hex(style.backgroundColor) || px(style.borderTopWidth) || px(style.borderLeftWidth) || style.display.includes("block") || style.display.includes("flex") || style.display.includes("grid")) return false
    }
    for (const node of element.childNodes) if (node.nodeType === 3 && node.nodeValue.trim()) hasText = true
    return hasText || element.textContent.trim().length > 0
  }
  const fontOf = (style) => {
    const font = {
      family: style.fontFamily.split(",")[0].replace(/["']/g, "").trim(),
      size: px(style.fontSize),
      weight: Number(style.fontWeight),
      lineHeight: style.lineHeight === "normal" ? null : px(style.lineHeight),
      letterSpacing: style.letterSpacing === "normal" ? 0 : px(style.letterSpacing),
    }
    if (style.fontStyle !== "normal") font.style = style.fontStyle
    // OpenType features change advances: tabular figures are wider than proportional ones.
    const features = [style.fontVariantNumeric, style.fontFeatureSettings].filter((value) => value && value !== "normal")
    if (features.length) font.features = features.join(" ")
    return font
  }
  const textOf = (element, whole) => {
    const parts = whole ? [element] : [...element.childNodes].filter((node) => node.nodeType === 3 && node.nodeValue.trim())
    if (!parts.length) return null
    const content = (whole ? element.textContent : parts.map((node) => node.nodeValue).join("")).replace(/\\s+/g, " ").trim()
    if (!content) return null
    const range = document.createRange()
    let rect = null
    let lines = new Set()
    for (const part of parts) {
      if (whole) range.selectNodeContents(part)
      else range.selectNode(part)
      for (const line of range.getClientRects()) if (line.width > 0) lines.add(Math.round(line.top))
      const bounds = range.getBoundingClientRect()
      rect = rect ? { x: Math.min(rect.x, bounds.x), y: Math.min(rect.y, bounds.y), right: Math.max(rect.right, bounds.right), bottom: Math.max(rect.bottom, bounds.bottom) } : { x: bounds.x, y: bounds.y, right: bounds.right, bottom: bounds.bottom }
    }
    const style = getComputedStyle(element)
    const color = hex(style.color)
    const text = {
      content,
      box: [round(rect.x), round(rect.y), round(rect.right - rect.x), round(rect.bottom - rect.y)],
      lines: lines.size,
      font: fontOf(style),
      align: style.textAlign,
      color,
      colorTokens: tokensOf(color),
    }
    // Only this element's own text: its other text sits in children with paint of their own.
    if (!whole && [...element.children].some((child) => child.textContent.trim())) text.partial = true
    // Inline children styled apart (bold, code, a link's color) are runs, as spans of NSH's AttributedText.
    if (whole && element.children.length) {
      const runs = []
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        const value = walker.currentNode.nodeValue
        if (!value) continue
        const runStyle = getComputedStyle(walker.currentNode.parentElement)
        const runColor = hex(runStyle.color)
        const font = fontOf(runStyle)
        const last = runs.at(-1)
        if (last && last.color === runColor && JSON.stringify(last.font) === JSON.stringify(font)) last.content += value
        else runs.push({ content: value, font, color: runColor, colorTokens: tokensOf(runColor) })
      }
      for (const run of runs) run.content = run.content.replace(/\\s+/g, " ")
      if (runs.length > 1) text.runs = runs
      // All of it in one inline child (a paragraph that is one <strong>): that child's style is the text's.
      else if (runs.length === 1) Object.assign(text, { font: runs[0].font, color: runs[0].color, colorTokens: runs[0].colorTokens })
    }
    return text
  }

  const nodes = [{ id: 0, parent: null, kind: "Root", bounds: [0, 0, innerWidth, innerHeight] }]
  const walk = (element, parentId, parentOpacity = 1) => {
    if (SKIP.has(element.tagName)) return
    const rect = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    if (style.display === "none") return
    const svg = element.tagName === "svg" || element instanceof SVGSVGElement
    const opacity = parentOpacity * Number(style.opacity)
    const shown = visible(element, rect)
    let id = parentId
    if (shown) {
      const info = ax.get(element) ?? null
      const leaf = !svg && textLeaf(element)
      const text = svg ? null : textOf(element, leaf)
      const background = hex(style.backgroundColor)
      const borderWidths = [px(style.borderTopWidth), px(style.borderRightWidth), px(style.borderBottomWidth), px(style.borderLeftWidth)]
      const borderSide = ["Top", "Right", "Bottom", "Left"][borderWidths.findIndex((width) => width > 0)]
      const borderColor = borderSide ? hex(style["border" + borderSide + "Color"]) : null
      const shadow = style.boxShadow !== "none"
      const overflow = [style.overflowX, style.overflowY]
      const scrolls = (["auto", "scroll"].includes(style.overflowY) && element.scrollHeight > element.clientHeight + 1) || (["auto", "scroll"].includes(style.overflowX) && element.scrollWidth > element.clientWidth + 1)
      const meaningful = (info && (!PLAIN.includes(info.role) || info.name)) || text || background || borderColor || shadow || svg || element.tagName === "IMG" || element.tagName === "INPUT" || element.tagName === "TEXTAREA" || scrolls || element.dataset.testid
      if (meaningful) {
        id = nodes.length
        const chain = ownerChain(element)
        const node = { id, parent: parentId, kind: svg ? "Icon" : element.tagName === "IMG" ? "Image" : scrolls ? "ScrollView" : text ? "Text" : "View", tag: element.tagName.toLowerCase(), bounds: box(rect) }
        if (info?.role && !PLAIN.includes(info.role)) node.role = info.role
        if (info?.name) node.name = info.name
        if (info?.value !== null && info?.value !== undefined && info.value !== "") node.value = info.value
        if (info?.states?.length) node.states = info.states
        if (element.dataset.testid) node.testID = element.dataset.testid
        if (text) node.text = text
        if (svg) { const color = hex(style.color); node.text = undefined; node.icon = { color, colorTokens: tokensOf(color) } }
        const corners = [px(style.borderTopLeftRadius), px(style.borderTopRightRadius), px(style.borderBottomRightRadius), px(style.borderBottomLeftRadius)]
        const stylePart = {}
        if (background) { stylePart.background = background; stylePart.backgroundTokens = tokensOf(background) }
        if (borderColor) stylePart.border = { widths: borderWidths, color: borderColor, colorTokens: tokensOf(borderColor) }
        if (corners.some(Boolean)) node.corners = corners
        const padding = [px(style.paddingTop), px(style.paddingRight), px(style.paddingBottom), px(style.paddingLeft)]
        if (padding.some(Boolean)) stylePart.padding = padding
        if ((style.display.includes("flex") || style.display.includes("grid")) && (px(style.rowGap) || px(style.columnGap))) stylePart.gap = [px(style.rowGap), px(style.columnGap)]
        if (Number(style.opacity) < 1) stylePart.opacity = Number(style.opacity)
        if (opacity < 1) node.effectiveOpacity = Math.round(opacity * 1000) / 1000
        if (shadow) stylePart.shadow = true
        if (Object.keys(stylePart).length) node.style = stylePart
        if (overflow.some((value) => value !== "visible")) node.clips = true
        if (scrolls) node.scroll = { horizontal: element.scrollWidth > element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1, contentSize: [element.scrollWidth, element.scrollHeight] }
        if (chain.length) { node.owner = chain[0]; node.chain = chain }
        nodes.push(node)
        if (svg || (text && leaf)) return
      }
    }
    if (svg) return
    if (element.shadowRoot) for (const child of element.shadowRoot.children) walk(child, id, opacity)
    for (const child of element.children) walk(child, id, opacity)
  }
  walk(document.body, 0)
  delete globalThis.__ocRefAx
  globalThis.__ocRefTypes = types
  return { viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio }, tokens, owners, nodes, dir: document.documentElement.dir || "ltr", lang: document.documentElement.lang || null }
})()`

/**
 * The module that defines each component the page's owners name, from the
 * function's own location (`[[FunctionLocation]]`) and the script it is in
 * (`watchScripts`).
 * Returns repository paths, or `node_modules/<package>` for a library.
 */
const resolveOwnerFiles = async (client, scriptUrls, repoRoot) => {
  const { result } = await client.send("Runtime.evaluate", { expression: "globalThis.__ocRefTypes" })
  if (!result?.objectId) return []
  const { result: entries } = await client.send("Runtime.getProperties", { objectId: result.objectId, ownProperties: true })
  const files = []
  await Promise.all(entries.filter((entry) => /^\d+$/.test(entry.name) && entry.value?.objectId).map(async (entry) => {
    const { internalProperties = [] } = await client.send("Runtime.getProperties", { objectId: entry.value.objectId, ownProperties: true })
    const location = internalProperties.find((property) => property.name === "[[FunctionLocation]]")?.value?.value
    files[Number(entry.name)] = location ? repoPath(scriptUrls.get(location.scriptId), repoRoot) : null
  }))
  await client.send("Runtime.evaluate", { expression: "delete globalThis.__ocRefTypes" })
  return files
}

/**
 * Collects the URL of every script the page loads, for `readPage` to name the
 * module a component comes from. Enabled before the page loads: enabling the
 * debugger later replays every module Vite served, seconds on a dev server.
 */
export const watchScripts = async (client) => {
  const urls = new Map()
  client.on("Debugger.scriptParsed", ({ scriptId, url }) => urls.set(scriptId, url))
  await client.send("Debugger.enable")
  return urls
}

/** A module URL the dev server serves as a repository path, or `node_modules/<package>`. */
export const repoPath = (url, repoRoot) => {
  if (!url) return null
  let path
  try { path = decodeURIComponent(new URL(url).pathname) } catch { return null }
  const deps = /\/node_modules\/\.vite[^/]*\/deps\/([^/?]+?)\.js$/.exec(path)
  if (deps) return `node_modules/${deps[1].startsWith("chunk-") ? "?" : deps[1].replace(/^(@[^_]+)_/, "$1/").replaceAll("_", "/")}`
  const modules = /\/node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(path)
  if (modules) return `node_modules/${modules[1]}`
  const root = repoRoot.replaceAll("\\", "/")
  const absolute = path.startsWith("/@fs/") ? path.slice(4) : path
  if (absolute.startsWith(`${root}/`)) return absolute.slice(root.length + 1)
  return absolute.startsWith("/src/") ? `packages/web${absolute}` : absolute
}

/**
 * Gives each owner its file and drops library components (Radix, cmdk and
 * the like) from the owners and chains: a writer ports the app's components.
 */
const attachOwnerFiles = (tree, files) => {
  const kept = new Map()
  const owners = []
  for (const owner of tree.owners) {
    const file = files[owner.type] ?? null
    if (file?.startsWith("node_modules/")) continue
    kept.set(owner.id, owners.length)
    // A component React knows only by a compiler's temporary (`_c2 = memo(...)`) is named after its file.
    const base = file?.split("/").pop().replace(/\.[jt]sx?$/, "") ?? null
    // The dev server renames a component whose name its module already uses (`ComposerEditor2`).
    const component = base && (/^(_c\d*|Anonymous)$/.test(owner.component) || owner.component === `${base}${owner.component.slice(base.length)}` && /^\d+$/.test(owner.component.slice(base.length))) ? base : owner.component
    owners.push({ id: owners.length, component, file })
  }
  for (const node of tree.nodes) {
    if (!node.chain) continue
    const chain = node.chain.filter((id) => kept.has(id)).map((id) => kept.get(id))
    if (chain.length) {
      node.owner = chain[0]
      node.chain = chain
    } else {
      delete node.owner
      delete node.chain
    }
  }
  return { ...tree, owners }
}

/** Per owner instance: its component, file and the union of the nodes it drew, in tree order. */
export const ownerMap = (tree) => {
  const regions = new Map()
  for (const node of tree.nodes) {
    for (const id of node.chain ?? []) {
      const [x, y, width, height] = node.bounds
      const region = regions.get(id)
      if (!region) regions.set(id, { x, y, right: x + width, bottom: y + height, nodes: 1, first: node.id })
      else Object.assign(region, { x: Math.min(region.x, x), y: Math.min(region.y, y), right: Math.max(region.right, x + width), bottom: Math.max(region.bottom, y + height), nodes: region.nodes + 1 })
    }
  }
  const round = (value) => Math.round(value * 100) / 100
  return tree.owners
    .filter((owner) => regions.has(owner.id))
    .map((owner) => {
      const region = regions.get(owner.id)
      return { ...owner, bounds: [round(region.x), round(region.y), round(region.right - region.x), round(region.bottom - region.y)], nodes: region.nodes, firstNode: region.first }
    })
    .sort((a, b) => a.firstNode - b.firstNode)
}

/**
 * Reads the page into `dir`: `shot.png` at the page's device pixel ratio,
 * `tree.json` and `owners.json`. Returns how long each read took. With
 * `wholePage`, what lies below the viewport is read and shot too, so a unit
 * fixture taller than the window is compared whole, as NSH's dump measures it.
 */
export const readPage = async (page, dir, { repoRoot, scriptUrls, meta, wholePage = false }) => {
  const timings = {}
  let started = Date.now()
  const { data } = await page.client.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: wholePage }, { timeoutMs: 30_000 })
  writeFileSync(join(dir, "shot.png"), Buffer.from(data, "base64"))
  timings.screenshot = Date.now() - started
  started = Date.now()
  const axNodes = await tagAccessibility(page.client)
  timings.accessibility = Date.now() - started
  started = Date.now()
  const collected = await page.evaluate(collectExpression(wholePage))
  timings.collect = Date.now() - started
  started = Date.now()
  const tree = attachOwnerFiles({ format: LAYOUT_FORMAT, source: "react", ...meta, ...collected }, await resolveOwnerFiles(page.client, scriptUrls, repoRoot))
  timings.owners = Date.now() - started
  writeFileSync(join(dir, "tree.json"), JSON.stringify(tree))
  writeFileSync(join(dir, "owners.json"), JSON.stringify({ format: "oc-owners/1", viewport: tree.viewport, owners: ownerMap(tree) }, null, 1))
  return { timings, counts: { nodes: tree.nodes.length, owners: tree.owners.length, axTagged: axNodes } }
}
