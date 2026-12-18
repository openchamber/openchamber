#!/usr/bin/env node
// Captures one state of both apps and lists every measurable difference.
//   node pair.mjs <chrome-port> <nsh-tab> <react-tab> <out-dir> [--root-nsh sel] [--root-react sel]
//   node pair.mjs --diff <nsh.json> <react.json> [out.txt]     compare two existing dumps
// Writes <out>/nsh.png, react.png, nsh.json, react.json, diff.txt, diff.json.
//
// Matching: a visible text by its string (repeats paired in reading order), a control by its
// accessible name (aria-label, else title) plus role. Compared: box (x, y, w, h; 1 px tolerance),
// text color, font size, weight, family's first name, line height, letter spacing; for controls
// also background, border colors and widths, radius, opacity and shadow presence.
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)

const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null }

const parseColor = (value) => {
  const m = /rgba?\(([^)]+)\)/.exec(value ?? "")
  if (!m) return null
  const parts = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
  return [parts[0], parts[1], parts[2], parts[3] ?? 1]
}
const colorDiff = (a, b) => {
  const x = parseColor(a), y = parseColor(b)
  if (!x || !y) return a === b ? 0 : 999
  if (x[3] === 0 && y[3] === 0) return 0
  return Math.max(Math.abs(x[0] - y[0]), Math.abs(x[1] - y[1]), Math.abs(x[2] - y[2]), Math.round(Math.abs(x[3] - y[3]) * 255))
}
const px = (v) => (v == null ? null : parseFloat(v))
const family = (f) => (f ?? "").split(",")[0].replace(/["']/g, "").trim().toLowerCase()

const keyed = (dump, kind) => {
  const map = new Map()
  const nodes = [...dump.nodes].sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0])
  const [vw, vh] = dump.viewport
  for (const node of nodes) {
    const [x, y, w, h] = node.box
    if (x >= vw || y >= vh || x + w <= 0 || y + h <= 0) continue
    let key = null
    if (kind === "text") {
      if (!node.text || node.text.length < 1) continue
      key = node.text.replace(/\s+/g, " ").trim()
      if (!key) continue
    } else {
      const name = node.label
      if (!name) continue
      const native = ["button", "input", "textarea", "a", "select", "aside", "nav", "h1", "h2", "h3", "section", "dialog"].includes(node.tag)
      if (!node.role && !native) continue
      key = name
    }
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(node)
  }
  return map
}

// A text in NSH sits in a span inside a labeled div; React's in a span or the element itself.
// Several elements can carry the same own text (a label and its run); keep the innermost per area.
const dedupe = (list) => {
  const out = []
  for (const node of list) {
    const same = out.find((o) => Math.abs(o.box[0] - node.box[0]) < 3 && Math.abs(o.box[1] - node.box[1]) < 3)
    if (same) { if (node.depth > same.depth) out[out.indexOf(same)] = node } else out.push(node)
  }
  return out
}

const compare = (nsh, react) => {
  const findings = []
  const add = (kind, key, what, n, r, detail) => findings.push({ kind, key, what, nsh: n, react: r, detail })
  for (const kind of ["text", "control"]) {
    const a = keyed(nsh, kind), b = keyed(react, kind)
    if (kind === "text") {
      for (const [key, list] of [...a]) {
        if (!key.endsWith("…") || b.has(key)) continue
        const prefix = key.slice(0, -1).trimEnd()
        const full = [...b.keys()].find((k) => k.startsWith(prefix) && !a.has(k))
        if (full) { a.delete(key); a.set(full, list.map((n) => ({ ...n, truncated: true }))) }
      }
    }
    for (const [key, rlist0] of b) {
      const rlist = dedupe(rlist0)
      const nlist = dedupe(a.get(key) ?? [])
      rlist.forEach((r, i) => {
        const n = nlist[i]
        if (!n) { add(kind, key, "missing in NSH", null, r.box, `${r.tag} at ${r.box.map(Math.round).join(",")}`); return }
        const nb = kind === "text" ? (n.tbox ?? n.box) : n.box, rb = kind === "text" ? (r.tbox ?? r.box) : r.box
        const [nx, ny, nw, nh] = nb, [rx, ry, rw, rh] = rb
        const geo = []
        if (Math.abs(nx - rx) > 1) geo.push(`x ${(nx - rx).toFixed(1)}`)
        if (Math.abs(ny - ry) > 1) geo.push(`y ${(ny - ry).toFixed(1)}`)
        if (Math.abs(nw - rw) > (kind === "text" ? Math.max(1, rw * 0.035) : 1)) geo.push(`w ${(nw - rw).toFixed(1)}`)
        if (Math.abs(nh - rh) > 1) geo.push(`h ${(nh - rh).toFixed(1)}`)
        if (geo.length) add(kind, key, "geometry", nb, rb, geo.join(", "))
        const ns = n.style, rs = r.style
        if (kind === "text") {
          const c = colorDiff(ns.color, rs.color); if (c > 3) add(kind, key, "color", ns.color, rs.color, `Δ${c}`)
          if (px(ns.fontSize) !== px(rs.fontSize)) add(kind, key, "font-size", ns.fontSize, rs.fontSize)
          if (String(ns.fontWeight) !== String(rs.fontWeight)) add(kind, key, "font-weight", ns.fontWeight, rs.fontWeight)
          if (family(ns.fontFamily) !== family(rs.fontFamily)) add(kind, key, "font-family", family(ns.fontFamily), family(rs.fontFamily))
          if (rs.lineHeight !== "normal" && ns.lineHeight !== "normal" && Math.abs(px(ns.lineHeight) - px(rs.lineHeight)) > 0.5) add(kind, key, "line-height", ns.lineHeight, rs.lineHeight)
          if (rs.letterSpacing !== ns.letterSpacing && !(rs.letterSpacing === "normal" && px(ns.letterSpacing) === 0) && !(ns.letterSpacing === "normal" && px(rs.letterSpacing) === 0)) add(kind, key, "letter-spacing", ns.letterSpacing, rs.letterSpacing)
        } else {
          const bg = colorDiff(ns.backgroundColor, rs.backgroundColor); if (bg > 3) add(kind, key, "background", ns.backgroundColor, rs.backgroundColor, `Δ${bg}`)
          for (const side of ["Top", "Right", "Bottom", "Left"]) {
            const nw = px(ns[`border${side}Width`]), rw = px(rs[`border${side}Width`])
            if (Math.abs(nw - rw) > 0.25) add(kind, key, `border-${side.toLowerCase()}-width`, ns[`border${side}Width`], rs[`border${side}Width`])
            else if (rw > 0) { const d = colorDiff(ns[`border${side}Color`], rs[`border${side}Color`]); if (d > 3) add(kind, key, `border-${side.toLowerCase()}-color`, ns[`border${side}Color`], rs[`border${side}Color`], `Δ${d}`) }
          }
          const rad = ["TopLeft", "TopRight", "BottomLeft", "BottomRight"].map((c) => [px(ns[`border${c}Radius`]), px(rs[`border${c}Radius`])])
          if (rad.some(([x, y]) => Math.abs(Math.min(x, nh / 2) - Math.min(y, rh / 2)) > 0.5)) add(kind, key, "radius", rad.map((p) => p[0]).join("/"), rad.map((p) => p[1]).join("/"))
          if (Math.abs(px(ns.opacity) - px(rs.opacity)) > 0.02) add(kind, key, "opacity", ns.opacity, rs.opacity)
          if ((ns.boxShadow === "none") !== (rs.boxShadow === "none")) add(kind, key, "shadow", ns.boxShadow, rs.boxShadow)
        }
      })
      for (let i = rlist.length; i < nlist.length; i++) add(kind, key, "extra in NSH", nlist[i].box, null, `${nlist[i].tag} at ${nlist[i].box.map(Math.round).join(",")}`)
    }
    for (const [key, nlist0] of a) if (!b.has(key)) for (const n of dedupe(nlist0)) add(kind, key, "extra in NSH", n.box, null, `${n.tag} at ${n.box.map(Math.round).join(",")}`)
  }
  return findings
}

const report = (findings) => {
  const order = ["missing in NSH", "extra in NSH", "geometry", "background", "color", "font-size", "font-weight", "font-family", "line-height", "letter-spacing", "radius", "shadow", "opacity"]
  const sorted = [...findings].sort((a, b) => (order.indexOf(a.what) - order.indexOf(b.what)) || (a.react?.[1] ?? a.nsh?.[1] ?? 0) - (b.react?.[1] ?? b.nsh?.[1] ?? 0))
  const counts = {}; for (const f of findings) counts[f.what] = (counts[f.what] ?? 0) + 1
  const lines = [`${findings.length} differences: ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ")}`]
  for (const f of sorted) {
    const fmt = (v) => (Array.isArray(v) ? `[${v.map((x) => Math.round(x * 10) / 10).join(",")}]` : v)
    lines.push(`${f.what.padEnd(16)} ${f.kind.padEnd(7)} ${JSON.stringify(f.key).slice(0, 70).padEnd(72)} nsh ${fmt(f.nsh)}  react ${fmt(f.react)}${f.detail ? `  (${f.detail})` : ""}`)
  }
  return lines.join("\n") + "\n"
}

if (args[0] === "--diff") {
  const [nshFile, reactFile, outFile] = args.slice(1)
  const findings = compare(JSON.parse(readFileSync(nshFile, "utf8")), JSON.parse(readFileSync(reactFile, "utf8")))
  const text = report(findings)
  if (outFile) writeFileSync(outFile, text); else process.stdout.write(text)
  process.exit(0)
}

const [port, nshTab, reactTab, out] = args
if (!port || !nshTab || !reactTab || !out) { console.error("usage: pair.mjs <port> <nsh-tab> <react-tab> <out-dir>"); process.exit(2) }
mkdirSync(out, { recursive: true })
const cdp = (...a) => execFileSync(process.execPath, [join(here, "cdp.mjs"), port, ...a], { encoding: "utf8", windowsHide:true })
cdp("dump", nshTab, join(out, "nsh.json"), ...(opt("--root-nsh") ? [opt("--root-nsh")] : []))
cdp("dump", reactTab, join(out, "react.json"), ...(opt("--root-react") ? [opt("--root-react")] : []))
cdp("shot", nshTab, join(out, "nsh.png"))
cdp("shot", reactTab, join(out, "react.png"))
const findings = compare(JSON.parse(readFileSync(join(out, "nsh.json"), "utf8")), JSON.parse(readFileSync(join(out, "react.json"), "utf8")))
writeFileSync(join(out, "diff.json"), JSON.stringify(findings, null, 1))
const text = report(findings)
writeFileSync(join(out, "diff.txt"), text)
process.stdout.write(text.split("\n").slice(0, 60).join("\n") + (text.split("\n").length > 60 ? `\n... ${out}/diff.txt\n` : ""))
