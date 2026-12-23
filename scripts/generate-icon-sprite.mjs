/**
 * Generates the SVG icon sprite file from @remixicon/react bundle.
 *
 * Usage: bun run scripts/generate-icon-sprite.mjs
 *
 * Reads the minified @remixicon/react bundle, extracts SVG path data
 * for all Ri* icons used in packages/ui/src, and writes
 * packages/ui/src/components/icon/sprite.ts.
 */

import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs"
import { resolve, dirname } from "node:path"
import { fileURLToPath } from "node:url"

import { glyphInner } from "./brand/geometry.mjs"
import { leadBotGlyphs } from "./icons/lead-bots.mjs"
import { openInAppGlyphs } from "./icons/open-in-apps.mjs"
import { machineGlyphs } from "./icons/machines.mjs"

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(__dirname, "..")
const remixPath = resolve(repoRoot, "node_modules/@remixicon/react/index.mjs")
const outPath = resolve(repoRoot, "packages/ui/src/components/icon/sprite.ts")

const customIconData = new Map([
  ...openInAppGlyphs,
  ...machineGlyphs,
  ...leadBotGlyphs,
  ["machine", `<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 12h18M7 8h2M7 16h2"/></g>`],
  ["git-graph", `<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v3m0 5v12M18 2v9m0 5v1c0 4-12 1-12 5"/><circle cx="6" cy="7.5" r="2.5"/><circle cx="18" cy="13.5" r="2.5"/></g>`],
  ["phone-hang-up", `<path d="M2 15.8v-3.4C2 10 6.2 7.6 12 7.6s10 2.4 10 4.8v3.4l-5.5-1.1-.6-3a15 15 0 0 0-7.8 0l-.6 3Z" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="2"/>`],
  // The OpenChamber glyph from scripts/brand, scaled from its 32 grid to 24.
  // Its brand stroke turns hairline at row size next to Remixicon's 2px
  // lines, so the sprite draws it heavier.
  ["openchamber", `<g transform="scale(0.75)">${glyphInner({ stroke: 2.1 })}</g>`],
  // OpenCode's mark (packages/identity/mark.svg in the OpenCode repository):
  // a 4:5 frame with the lower half of its opening filled, drawn as a 2px line
  // to sit beside Remixicon's line glyphs.
  [
    "opencode",
    `<path fill="none" stroke="currentColor" stroke-width="2" d="M6 4.5h12v15H6Z"/><path fill="currentColor" d="M9 10.5h6v6H9Z"/>`,
  ],
  // Worktree: Remixicon has none. Its folder with the bottom-right corner cut
  // away for an emblem, as `folder-shared` does, holding a three-node branch
  // in 2px lines like `git-branch`.
  [
    "worktree",
    `<path fill="currentColor" d="M22 11H20V7H11.5858L9.58579 5H4V19H11V21H3C2.44772 21 2 20.5523 2 20V4C2 3.44772 2.44772 3 3 3H10.4142L12.4142 5H21C21.5523 5 22 5.44772 22 6V11Z"/><path fill="none" stroke="currentColor" stroke-width="2" d="M15.5 14V21M21 14V14.5C21 16.4 19.9 17.5 18 17.5H17.5C16.4 17.5 15.5 18.4 15.5 19.5"/><circle fill="currentColor" cx="15.5" cy="14" r="2"/><circle fill="currentColor" cx="21" cy="14" r="2"/><circle fill="currentColor" cx="15.5" cy="21" r="2"/>`,
  ],
  // Share: the system's share glyph, an open box with an arrow rising out of it, in 2px lines like
  // Remixicon. Remixicon's `share-box` points out of a corner and reads as an external link.
  [
    "share",
    `<path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M9 9H5V21H19V9H15"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12 15V3M8 7L12 3L16 7"/>`,
  ],
  // The center zone of the context panel window: Remixicon has a left, right
  // and bottom panel but no middle one. `layout-left` and `layout-right`
  // combined, so the three zone icons in a menu read as one set.
  [
    "layout-center",
    `<path fill="currentColor" d="M21 3C21.5523 3 22 3.44772 22 4V20C22 20.5523 21.5523 21 21 21H3C2.44772 21 2 20.5523 2 20V4C2 3.44772 2.44772 3 3 3H21ZM7 5H4V19H7V5ZM15 5H9V19H15V5ZM20 5H17V19H20V5Z"/>`,
  ],
  // Grouped calls in the transcript: one family, a sheet with another behind it, and inside it what
  // the calls did. The single call's own icon in its place read as another call.
  [
    "group-run",
    `<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M6.5 4H17.5"/><rect fill="none" stroke="currentColor" stroke-width="2" x="3" y="8" width="18" height="13" rx="2"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M7.5 12L10 14.5L7.5 17M12.5 17H16.5"/>`,
  ],
  [
    "group-edit",
    `<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M6.5 4H17.5"/><rect fill="none" stroke="currentColor" stroke-width="2" x="3" y="8" width="18" height="13" rx="2"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M6.5 14.5H10.5M8.5 12.5V16.5M13.5 14.5H17.5"/>`,
  ],
  [
    "group-explore",
    `<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M6.5 4H17.5"/><rect fill="none" stroke="currentColor" stroke-width="2" x="3" y="8" width="18" height="13" rx="2"/><circle fill="none" stroke="currentColor" stroke-width="1.8" cx="11.2" cy="13.8" r="2.6"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M13.2 15.8L15.5 18"/>`,
  ],
  [
    "group-other",
    `<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M6.5 4H17.5"/><rect fill="none" stroke="currentColor" stroke-width="2" x="3" y="8" width="18" height="13" rx="2"/><circle fill="currentColor" cx="8" cy="14.5" r="1.3"/><circle fill="currentColor" cx="12" cy="14.5" r="1.3"/><circle fill="currentColor" cx="16" cy="14.5" r="1.3"/>`,
  ],
  // Lead: an agent's head in 2px lines with its work branching down to three
  // sessions, what a lead does. Remixicon has no agent mark; the head keeps
  // it apart from `organization-chart` and `node-tree`, and it stays clear at
  // 14px in the sidebar's chevron slot. An earlier summit with a pennant read
  // as a coat hanger at that size.
  [
    "lead",
    `<rect fill="none" stroke="currentColor" stroke-width="2" x="6" y="2" width="12" height="9" rx="2.5"/><circle fill="currentColor" cx="10" cy="6.5" r="1.3"/><circle fill="currentColor" cx="14" cy="6.5" r="1.3"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" d="M12 11v6M5 17v-3h14v3"/><circle fill="currentColor" cx="5" cy="19.5" r="2.2"/><circle fill="currentColor" cx="12" cy="19.5" r="2.2"/><circle fill="currentColor" cx="19" cy="19.5" r="2.2"/>`,
  ],
  // The Session card toggle: a window whose upper right corner is fenced off
  // as a card. Drawn from the maintainer's mockup, a 2-unit stroke turned into
  // the sprite's filled form: the frame is a rounded rectangle (radius 2 on
  // the stroke's centre, so 3 outside and 1 inside), more rounded than
  // `layout-left`'s, as wide as the `computer` monitor's screen and as tall as
  // the monitor with its stand and placed as it is (x 2-22, y 3-22), so the
  // header's icons match in optical size and its edges land on whole pixels
  // at 16px; the fence is two straight lines, down from the top edge at x 13.5
  // to y 13 and across to the right edge, meeting in a square corner and
  // joining the frame square.
  [
    "panel-card",
    `<path fill="currentColor" fill-rule="evenodd" d="M5 3H19A3 3 0 0 1 22 6V19A3 3 0 0 1 19 22H5A3 3 0 0 1 2 19V6A3 3 0 0 1 5 3ZM5 5A1 1 0 0 0 4 6V19A1 1 0 0 0 5 20H19A1 1 0 0 0 20 19V6A1 1 0 0 0 19 5ZM12.5 5H14.5V12H20V14H12.5Z"/>`,
  ],
  // The left sidebar toggle, the Session card toggle's pair: the same rounded
  // frame, with `layout-left`'s full-height divider (x 7-9).
  [
    "panel-left",
    `<path fill="currentColor" fill-rule="evenodd" d="M5 3H19A3 3 0 0 1 22 6V19A3 3 0 0 1 19 22H5A3 3 0 0 1 2 19V6A3 3 0 0 1 5 3ZM5 5A1 1 0 0 0 4 6V19A1 1 0 0 0 5 20H19A1 1 0 0 0 20 19V6A1 1 0 0 0 19 5ZM7 5H9V20H7Z"/>`,
  ],
  // Command Code — corner squares + center square (official logo geometry).
  [
    "command-code",
    `<path fill="currentColor" d="M5.8 5.8h4.8v4.8h-4.8Z M13.4 5.8h4.8v4.8h-4.8Z M10.6 10.6h2.8v2.8h-2.8Z M5.8 13.4h4.8v4.8h-4.8Z M13.4 13.4h4.8v4.8h-4.8Z"/>`,
  ],
  // Linear logo, adapted from the supplied 100x100 mark to the 24x24 sprite viewBox.
  [
    "linear",
    `<g transform="translate(1.5 1.5) scale(0.21)"><path fill="currentColor" d="M1.22541 61.5228c-.2225-.9485.90748-1.5459 1.59638-.857L39.3342 97.1782c.6889.6889.0915 1.8189-.857 1.5964C20.0515 94.4522 5.54779 79.9485 1.22541 61.5228ZM.00189135 46.8891c-.01764375.2833.08887215.5599.28957165.7606L52.3503 99.7085c.2007.2007.4773.3075.7606.2896 2.3692-.1476 4.6938-.46 6.9624-.9259.7645-.157 1.0301-1.0963.4782-1.6481L2.57595 39.4485c-.55186-.5519-1.49117-.2863-1.648174.4782-.465915 2.2686-.77832 4.5932-.92588465 6.9624ZM4.21093 29.7054c-.16649.3738-.08169.8106.20765 1.1l64.77602 64.776c.2894.2894.7262.3742 1.1.2077 1.7861-.7956 3.5171-1.6927 5.1855-2.684.5521-.328.6373-1.0867.1832-1.5407L8.43566 24.3367c-.45409-.4541-1.21271-.3689-1.54074.1832-.99132 1.6686-1.88843 3.3994-2.68399 5.1855ZM12.6587 18.074c-.3701-.3701-.393-.9637-.0443-1.3541C21.7795 6.45931 35.1114 0 49.9519 0 77.5927 0 100 22.4073 100 50.0481c0 14.8405-6.4593 28.1724-16.7199 37.3375-.3903.3487-.984.3258-1.3542-.0443L12.6587 18.074Z"/></g>`,
  ],
  // Cloudflare logo, reduced to a single currentColor silhouette.
  [
    "cloudflare",
    `<g transform="translate(0.2 0.2) scale(0.18)"><path fill="currentColor" d="M87.295 89.022c.763-2.617.472-5.015-.8-6.796-1.163-1.635-3.125-2.58-5.488-2.689l-44.737-.581c-.291 0-.545-.145-.691-.363s-.182-.509-.109-.8c.145-.436.581-.763 1.054-.8l45.137-.581c5.342-.254 11.157-4.579 13.192-9.885l2.58-6.723c.109-.291.145-.581.073-.872-2.906-13.158-14.644-22.97-28.672-22.97-12.938 0-23.913 8.359-27.838 19.952a13.35 13.35 0 0 0-9.267-2.58c-6.215.618-11.193 5.597-11.811 11.811-.145 1.599-.036 3.162.327 4.615C10.104 70.051 2 78.337 2 88.549c0 .909.073 1.817.182 2.726a.895.895 0 0 0 .872.763h82.57c.472 0 .909-.327 1.054-.8l.617-2.216z"/><path fill="currentColor" d="M101.542 60.275c-.4 0-.836 0-1.236.036-.291 0-.545.218-.654.509l-1.744 6.069c-.763 2.617-.472 5.015.8 6.796 1.163 1.635 3.125 2.58 5.488 2.689l9.522.581c.291 0 .545.145.691.363.145.218.182.545.109.8-.145.436-.581.763-1.054.8l-9.924.582c-5.379.254-11.157 4.579-13.192 9.885l-.727 1.853c-.145.363.109.727.509.727h34.089c.4 0 .763-.254.872-.654.581-2.108.909-4.325.909-6.614 0-13.447-10.975-24.422-24.458-24.422"/></g>`,
  ],
])

const UNTYPED_ICON_NAMES = ["group-edit", "group-explore", "group-other", "group-run", "scissors"]

const source = readFileSync(remixPath, "utf-8")

// --- Step 1: extract variable → path mapping ---
// Pattern: const VARNAME=({color:...})=>...createElement("path",{d:"PATH_DATA"})...,
// Each icon is defined as `const X=...` where X is 1-4 chars.
const varPathMap = new Map()
const varRegex = /(?:[,;]const |\),)([A-Za-z0-9_$]{1,4})=\([{]color:/g
// Find all variable definitions and their boundaries
const varPositions = []
let m
while ((m = varRegex.exec(source)) !== null) {
  varPositions.push({
    varName: m[1],
    start: m.index + m[0].length - 1, // first `{` after `=({color:`
  })
}

for (let i = 0; i < varPositions.length; i++) {
  const current = varPositions[i]
  const next = varPositions[i + 1]
  // End at the )), just before the next variable definition
  const end = next
    ? source.indexOf("))," + next.varName + "=(", current.start)
    : source.length
  if (end < 0 || end < current.start) continue
  const segment = source.slice(current.start, end)
  const pathRegex = /\w+\.createElement\("path",[{]d:"([^"]*)"/g
  let pm
  const paths = []
  while ((pm = pathRegex.exec(segment)) !== null) {
    paths.push(pm[1])
  }
  if (paths.length > 0) {
    varPathMap.set(current.varName, paths)
  }
}

// --- Step 2: extract export mapping ---
// The export map is near the end of the file:
// export{V1 as Ri...Z2 as RiLast};
const exportRegex = /export[{]([^}]+)[}]/
const exportMatch = exportRegex.exec(source)
if (!exportMatch) {
  console.error("Could not find export mapping in remixicon bundle")
  process.exit(1)
}

const nameToVar = new Map()
const entries = exportMatch[1].split(",")
for (const entry of entries) {
  // Pattern: VAR as RiIconName
  const parts = entry.trim().split(" as ")
  if (parts.length === 2) {
    nameToVar.set(parts[1].trim(), parts[0].trim())
  }
}

const remixToSpriteName = (name) => {
  // RiArrowDownSLine → arrow-down-s
  // RiGithubFill → github-fill (keep Fill for fill variants)
  return name
    .replace(/^Ri/, "")
    .replace(/Line$/, "")
    .replace(/([a-z])([A-Z0-9])/g, "$1-$2")
    .replace(/([0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
}

const spriteNameToRi = new Map()
const hasRemixVariantSuffix = (name) => name.endsWith("Line") || name.endsWith("Fill")
const shouldPreferSpriteCandidate = (current, candidate) => {
  if (!current) return true
  if (!hasRemixVariantSuffix(candidate) && hasRemixVariantSuffix(current)) return true
  if (!hasRemixVariantSuffix(current)) return false
  if (candidate.endsWith("Line") && !current.endsWith("Line")) return true
  return false
}

for (const iconName of nameToVar.keys()) {
  const spriteName = remixToSpriteName(iconName)
  const current = spriteNameToRi.get(spriteName)
  if (shouldPreferSpriteCandidate(current, iconName)) {
    spriteNameToRi.set(spriteName, iconName)
  }
}

// --- Step 3: find which icons we actually use ---
const srcDir = resolve(repoRoot, "packages/ui/src")

// Helper: convert kebab-case name back to RiName
function nameToRi(kebab) {
  // "arrow-down-sline" → RiArrowDownSline
  const parts = kebab.split("-")
  let result = "Ri"
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (i > 0 && /^\d/.test(part)) {
      result += part[0].toUpperCase() + part.slice(1)
    } else {
      result += part.charAt(0).toUpperCase() + part.slice(1)
    }
  }
  return result
}

// Finish step 3 synchronously with simpler approach
function findAllSourceFiles(dir) {
  const results = []
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry)
    try {
      const st = statSync(full)
      if (st.isDirectory()) {
        if (entry === "node_modules") continue
        results.push(...findAllSourceFiles(full))
      } else if (/\.(tsx?)$/.test(entry) && full !== outPath) {
        results.push(full)
      }
    } catch { /* skip */ }
  }
  return results
}

const allSrcFiles = findAllSourceFiles(srcDir)
const usedIcons = new Set()
const usedCustomIcons = new Set()
const addKebabIcon = (kebab) => {
  if (customIconData.has(kebab)) {
    usedCustomIcons.add(kebab)
    return true
  }

  const exactRiName = spriteNameToRi.get(kebab)
  if (exactRiName && !hasRemixVariantSuffix(exactRiName)) {
    usedIcons.add(exactRiName)
    return true
  }

  for (const suffix of ["Line", "Fill", ""]) {
    const riName = nameToRi(kebab) + suffix
    if (nameToVar.has(riName)) {
      usedIcons.add(riName)
      return true
    }
  }

  if (exactRiName) {
    usedIcons.add(exactRiName)
    return true
  }

  return false
}

const addIconLiterals = (content) => {
  const iconLiteralRegex = /["']([a-z][a-z0-9-]*)["']/g
  let literal
  while ((literal = iconLiteralRegex.exec(content)) !== null) {
    addKebabIcon(literal[1])
  }
}

function findMatchingBrace(content, openBraceIndex) {
  let depth = 0
  let quote = null
  let escaped = false
  let lineComment = false
  let blockComment = false

  for (let i = openBraceIndex; i < content.length; i++) {
    const char = content[i]
    const next = content[i + 1]

    if (lineComment) {
      if (char === "\n") lineComment = false
      continue
    }

    if (blockComment) {
      if (char === "*" && next === "/") {
        blockComment = false
        i++
      }
      continue
    }

    if (quote) {
      if (escaped) {
        escaped = false
      } else if (char === "\\") {
        escaped = true
      } else if (char === quote) {
        quote = null
      }
      continue
    }

    if (char === "/" && next === "/") {
      lineComment = true
      i++
      continue
    }

    if (char === "/" && next === "*") {
      blockComment = true
      i++
      continue
    }

    if (char === "\"" || char === "'" || char === "`") {
      quote = char
      continue
    }

    if (char === "{") {
      depth++
    } else if (char === "}") {
      depth--
      if (depth === 0) return i
    }
  }

  return -1
}

const addIconNameFunctionReturns = (content) => {
  const functionRegex = /(?:function\s+\w+\s*\([^)]*\)\s*:\s*IconName(?:\s*\|\s*null)?\s*|=\s*\([^)]*\)\s*:\s*IconName(?:\s*\|\s*null)?\s*=>\s*){/g
  let match
  while ((match = functionRegex.exec(content)) !== null) {
    const openBraceIndex = content.indexOf("{", match.index)
    if (openBraceIndex === -1) continue

    const closeBraceIndex = findMatchingBrace(content, openBraceIndex)
    if (closeBraceIndex === -1) continue

    const body = content.slice(openBraceIndex + 1, closeBraceIndex)
    const returnRegex = /\breturn\s+["']([a-z][a-z0-9-]*)["']/g
    let returnMatch
    while ((returnMatch = returnRegex.exec(body)) !== null) {
      addKebabIcon(returnMatch[1])
    }
    functionRegex.lastIndex = closeBraceIndex + 1
  }
}

const addTypedIconNameRecords = (content) => {
  const recordRegex = /:\s*Record<[^>]*IconName[^>]*>\s*=\s*{/g
  let match
  while ((match = recordRegex.exec(content)) !== null) {
    const openBraceIndex = content.indexOf("{", match.index)
    if (openBraceIndex === -1) continue

    const closeBraceIndex = findMatchingBrace(content, openBraceIndex)
    if (closeBraceIndex === -1) continue

    addIconLiterals(content.slice(openBraceIndex + 1, closeBraceIndex))
    recordRegex.lastIndex = closeBraceIndex + 1
  }
}

const addSatisfiedIconNameRecords = (content) => {
  for (const match of content.matchAll(/}\s*(?:as\s+const\s*)?satisfies\s+Record<[^>]*IconName[^>]*>/g)) {
    let depth = 0
    for (let i = match.index; i >= 0; i--) {
      if (content[i] === "}") depth++
      else if (content[i] === "{" && --depth === 0) {
        addIconLiterals(content.slice(i + 1, match.index))
        break
      }
    }
  }
}

const addIconNameVariableAssignments = (content) => {
  if (!/<Icon\b/.test(content)) return

  const variableRegex = /\b(?:const|let|var)\s+\w*IconName\b[^=]*=\s*([\s\S]*?);/g
  let match
  while ((match = variableRegex.exec(content)) !== null) {
    const initializer = match[1]
    const directLiteral = /^\s*["']([a-z][a-z0-9-]*)["']/.exec(initializer)
    if (directLiteral) {
      addKebabIcon(directLiteral[1])
    }

    const branchLiteralRegex = /(?:\?\?|[?:])\s*["']([a-z][a-z0-9-]*)["']/g
    let branchLiteral
    while ((branchLiteral = branchLiteralRegex.exec(initializer)) !== null) {
      addKebabIcon(branchLiteral[1])
    }
  }
}

for (const file of allSrcFiles) {
  const content = readFileSync(file, "utf-8")
  // Match RiIcons from @remixicon/react imports
  const iconRegex = /Ri[A-Z][A-Za-z0-9]+/g
  let im
  while ((im = iconRegex.exec(content)) !== null) {
    if (nameToVar.has(im[0])) {
      usedIcons.add(im[0])
    }
  }

  // Also scan for <Icon name="..." /> patterns (already-migrated icons)
  const iconNameRegex = /<Icon\b[^>]*\bname=(?:["']([^"']+)["']|{\s*["']([^"']+)["']\s*})/g
  let nm
  while ((nm = iconNameRegex.exec(content)) !== null) {
    addKebabIcon(nm[1] || nm[2])
  }
  // And every literal of a conditional name, e.g. name={pending ? "loader-4" : "gift"}.
  for (const expression of content.matchAll(/<Icon\b[^>]*?\bname=\{([^{}]*)\}/g)) {
    for (const literal of expression[1].matchAll(/["']([a-z][a-z0-9-]*)["']/g)) addKebabIcon(literal[1])
  }

  // Also scan for icon: 'kebab-name' / Icon: 'kebab-name' in object literals.
  const iconPropRegex = /\b[Ii]con:\s*["']([a-z][a-z0-9-]*)["']/g
  let ip
  while ((ip = iconPropRegex.exec(content)) !== null) {
    addKebabIcon(ip[1])
  }

  // Also scan JSX props named icon/Icon with a string literal value.
  const iconJsxPropRegex = /\b[Ii]con=(?:["']([^"']+)["']|{\s*["']([^"']+)["']\s*})/g
  let jp
  while ((jp = iconJsxPropRegex.exec(content)) !== null) {
    addKebabIcon(jp[1] || jp[2])
  }

  addIconNameFunctionReturns(content)
  addTypedIconNameRecords(content)
  addSatisfiedIconNameRecords(content)
  addIconNameVariableAssignments(content)
  // Shared constants can live outside JSX files and need no naming suffix.
  for (const match of content.matchAll(/\b(?:const|let|var)\s+\w+\s*:\s*IconName\s*=\s*["']([a-z][a-z0-9-]*)["']/g)) {
    addKebabIcon(match[1])
  }
}

for (const name of UNTYPED_ICON_NAMES) {
  if (!addKebabIcon(name)) console.warn(`  ⚠ Unknown icon in UNTYPED_ICON_NAMES: ${name}`)
}

console.log(`Found ${usedIcons.size} unique remixicon names used in source`)

// --- Step 4: build sprite data ---
const iconEntries = []
for (const iconName of [...usedIcons].sort()) {
  const varName = nameToVar.get(iconName)
  if (!varName) {
    console.warn(`  ⚠ Unknown icon: ${iconName}`)
    continue
  }
  const paths = varPathMap.get(varName)
  if (!paths || paths.length === 0) {
    console.warn(`  ⚠ No path data for: ${iconName} (var: ${varName})`)
    continue
  }

  // Build SVG content from paths
  const svgContent = paths
    .map((d) => `<path d="${d}" fill="currentColor"/>`)
    .join("")

  iconEntries.push({ name: iconName, content: svgContent })
}

for (const iconName of [...usedCustomIcons].sort()) {
  iconEntries.push({ name: iconName, content: customIconData.get(iconName) })
}

// --- Step 5: write sprite.ts ---
const spriteLines = iconEntries
  .map(({ name, content }) => ({
    name: name.startsWith("Ri") ? remixToSpriteName(name) : name,
    content,
  }))
  .sort((left, right) => left.name.localeCompare(right.name))
  .map(({ name, content }) => `  "${name}": \`${content}\`,`)

const spriteContent = `// This file is auto-generated by scripts/generate-icon-sprite.mjs
// Do not edit manually. Run the script to update.

export const iconSpriteData = {
${spriteLines.join("\n")}
} as const satisfies Record<string, string>;
`

writeFileSync(outPath, spriteContent, "utf-8")
console.log(`\n✅ Generated sprite data for ${iconEntries.length} icons → ${outPath}`)
console.log(`   Total sprite size: ${Buffer.byteLength(spriteContent).toLocaleString()} bytes`)
