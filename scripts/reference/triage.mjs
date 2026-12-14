/**
 * The triage table of a unit's comparer output (packages/nsh/DOCUMENTATION.md,
 * *Accepting UI differences*): one row per hint, with both measurements and
 * its class. Class B is decided here by the measurable criteria below; every
 * other hint takes its class, reason and evidence from the unit's
 * `triage.json` and stays "unclassified" until it has one.
 *
 *   node scripts/reference/triage.mjs --unit <unit> --react <react.{scheme}.layout.json> --nsh <gtk.{scheme}.layout.json>
 *       [--state closed] [--classes units/<unit>/triage.json] [--skip <test-id regex>] [--pseudo <text regex>]
 *
 * `{scheme}` in a path is replaced by light and dark. Prints, per scheme, the
 * comparer's whole output and exit status, then the table; exits 1 while a
 * hint is class A or unclassified.
 */
import { existsSync, readFileSync } from "node:fs"
import process from "node:process"

import { TOLERANCE, compareTrees, formatHints } from "./compare.mjs"

/** Class B: what two engines may differ by without anyone seeing it. */
export const SUB_VISIBLE = Object.freeze({
  // Bohdan's bound for a sub-visible difference: one point. The comparer already allows one point, so a geometry
  // hint is never class B by size alone; only the advance rule below can make a moved text class B.
  geometryPx: 1,
  // 8-bit levels per channel, alpha included.
  colorLevels: 3,
  // An end-anchored text whose width differs within the comparer's width tolerance keeps its anchored edge within this.
  anchoredEdgePx: 1,
})

const args = (() => {
  const out = { state: "closed" }
  const argv = process.argv.slice(2)
  for (let index = 0; index < argv.length; index += 2) out[argv[index].replace(/^--/, "")] = argv[index + 1]
  return out
})()

const GEOMETRY = /^(x|y|w|h|middle y) ([+-]?[\d.]+) px$/
const COLOR = /^(background|color|border color) (#[0-9a-f]{8}) (?:instead of|not from token .*, ) ?(#[0-9a-f]{8})$/i

const channels = (hex) => [1, 3, 5, 7].map((index) => Number.parseInt(hex.slice(index, index + 2), 16))

/** The class B a hint meets, with its measurement, or null. */
export const subVisible = (entry) => {
  const geometry = GEOMETRY.exec(entry.hint)
  if (geometry) {
    const delta = Number(geometry[2])
    if (Math.abs(delta) <= SUB_VISIBLE.geometryPx) return `B: ${geometry[1]} ${geometry[2]} px is within ${SUB_VISIBLE.geometryPx} px of box rounding`
    if (entry.kind === "text" && geometry[1] === "x" && entry.reference && entry.nsh) {
      const [rx, , rw] = entry.reference
      const [nx, , nw] = entry.nsh
      const end = nx + nw - (rx + rw)
      const width = nw - rw
      if (Math.abs(end) <= SUB_VISIBLE.anchoredEdgePx && Math.abs(width) <= Math.max(TOLERANCE.textPx, rw * TOLERANCE.textRatio)) {
        return `B: end-anchored text, right edge ${end >= 0 ? "+" : ""}${Math.round(end * 100) / 100} px; its x moves by its glyph advance difference (w ${width >= 0 ? "+" : ""}${Math.round(width * 100) / 100} px, ${Math.round((width / rw) * 1000) / 10} %)`
      }
    }
    return null
  }
  const color = COLOR.exec(entry.hint)
  if (color) {
    const nsh = channels(color[2].toLowerCase())
    const reference = channels(color[3].toLowerCase())
    const levels = Math.max(...nsh.map((value, index) => Math.abs(value - reference[index])))
    if (levels <= SUB_VISIBLE.colorLevels) return `B: ${color[1]} differs by ${levels} levels per channel at most`
  }
  return null
}

const measurement = (entry) => {
  const box = (value) => (value ? `[${value.map((v) => Math.round(v * 100) / 100).join(", ")}]` : "none")
  return `${box(entry.reference)} → ${box(entry.nsh)}`
}

const escape = (text) => String(text).replaceAll("|", "\\|")

const triage = () => {
  const classes = args.classes && existsSync(args.classes) ? JSON.parse(readFileSync(args.classes, "utf8")) : []
  let open = 0
  for (const scheme of ["light", "dark"]) {
    const react = JSON.parse(readFileSync(args.react.replace("{scheme}", scheme), "utf8"))
    const nsh = JSON.parse(readFileSync(args.nsh.replace("{scheme}", scheme), "utf8"))
    const result = compareTrees(react, nsh, {
      skip: args.skip === undefined ? undefined : new RegExp(args.skip),
      pseudo: args.pseudo === undefined ? undefined : new RegExp(args.pseudo),
    })
    const where = `${args.state} ${scheme}`
    console.log(`## ${args.unit}: ${where}\n\nComparer output (exit ${result.hints.length ? 1 : 0}):\n\n\`\`\`\n${formatHints(result)}\n\`\`\`\n`)
    if (!result.hints.length) continue
    console.log("| State and theme | Comparer hint or output line | React → NSH measurement | Class and reason | Evidence or crop |")
    console.log("|---|---|---|---|---|")
    for (const entry of result.hints) {
      const line = `${entry.label}: ${entry.hint}`
      const decided = subVisible(entry)
      const listed = classes.find((item) => (!item.state || item.state === args.state) && (!item.scheme || item.scheme === scheme) && new RegExp(item.match).test(line))
      const verdict = decided ?? (listed ? `${listed.class}: ${listed.reason}` : "unclassified")
      if (!verdict.startsWith("B") && !verdict.startsWith("C") && !verdict.startsWith("T")) open += 1
      console.log(`| ${where} | ${escape(line)} | ${measurement(entry)} | ${escape(verdict)} | ${escape(listed?.evidence ?? (decided ? "the measurement" : ""))} |`)
    }
    console.log("")
  }
  console.log(open ? `${open} hints are class A or unclassified: the unit is held.` : "Every hint is class B, C or T: the unit can land.")
  return open ? 1 : 0
}

if (import.meta.main ?? process.argv[1]?.endsWith("triage.mjs")) process.exitCode = triage()
