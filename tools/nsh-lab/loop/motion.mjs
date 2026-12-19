// What moved in one app and not in the other, from two recordings of page-kit's `record`.
const PROPERTIES = ["y", "height", "opacity", "turn", "color", "background"]
const ENOUGH = { y: 2, height: 2, opacity: 0.05, turn: 4 }

const changed = (property, a, b) => (property in ENOUGH ? Math.abs(a - b) > ENOUGH[property] : a !== b)

/** One property of one thing: from what, to what, when, and whether it went there in steps or at once. */
const trace = (frames, name, property) => {
  const points = frames.map(([at, things]) => [at, things[name]?.[property]])
  const first = points.findIndex(([, value]) => value !== undefined), last = points.findLastIndex(([, value]) => value !== undefined)
  // What arrives or leaves has no height outside its time, so a row that grows and one that pops in read differently.
  const known = points.flatMap(([at, value], index) => (value !== undefined ? [[at, value]] : property === "height" && (index === first - 1 || index === last + 1) ? [[at, 0]] : []))
  if (!known.length) return null
  const from = known[0][1], to = known[known.length - 1][1]
  const steps = known.filter(([, value], index) => index > 0 && value !== known[index - 1][1])
  const between = new Set(steps.map(([, value]) => value).filter((value) => value !== to && value !== from)).size
  const moves = changed(property, from, to) || (property in ENOUGH && steps.some(([, value]) => changed(property, value, to)))
  const start = steps.length ? known[known.indexOf(steps[0]) - 1][0] : 0
  const end = steps.length ? steps[steps.length - 1][0] : 0
  const at = (part) => known.find(([time]) => time >= start + (end - start) * part)?.[1]
  return { from, to, moves, smooth: moves && between >= 2, start, end, ms: end - start, way: [0.25, 0.5, 0.75].map(at) }
}

const life = (frames, name) => {
  const first = frames.findIndex(([, things]) => things[name]), last = frames.findLastIndex(([, things]) => things[name])
  return { appears: first > 0 ? frames[first][0] : null, leaves: last < frames.length - 1 ? frames[last + 1][0] : null }
}

export const summarize = ({ frames }) => {
  const things = {}
  for (const name of new Set(frames.flatMap(([, seen]) => Object.keys(seen)))) {
    const moves = {}
    for (const property of PROPERTIES) { const found = trace(frames, name, property); if (found?.moves) moves[property] = found }
    things[name] = { ...life(frames, name), moves }
  }
  return { frames: frames.length, ms: frames[frames.length - 1][0], things }
}

const told = (move) => {
  if (!move) return "does not change"
  const ends = `${move.from} → ${move.to}`
  return move.smooth ? `${ends} over ${move.ms} ms from ${move.start} ms (on the way ${move.way.join(", ")})` : `${ends} at once at ${move.end} ms`
}
const STILL = "is there all the time"
const shown = (thing) => {
  const parts = [thing.appears !== null && `appears at ${thing.appears} ms`, thing.leaves !== null && `is gone at ${thing.leaves} ms`].filter(Boolean)
  return parts.join(", ") || STILL
}

/** Two traces of one movement look the same to a person: both smooth or both at once, about as long, the same way.
 * A frame is 35 ms here, so the first quarter, where an ease-out is fastest, tells little. */
const alike = (property, a, b) => {
  if (!a || !b) return false
  if (a.smooth !== b.smooth || b.start - a.start > 200) return false
  if (!(property in ENOUGH)) return a.from === b.from && a.to === b.to && (!a.smooth || Math.abs(a.ms - b.ms) <= 80)
  const size = Math.abs((a.to - a.from) - (b.to - b.from))
  if (size > Math.max(ENOUGH[property], Math.abs(a.to - a.from) * 0.05)) return false
  if (!a.smooth) return true
  const span = Math.abs(a.to - a.from) || 1
  return Math.abs(a.ms - b.ms) <= Math.max(80, a.ms * 0.25) && a.way.every((value, index) => Math.abs((value - a.from) - (b.way[index] - b.from)) <= span * (index ? 0.25 : 0.5) + ENOUGH[property])
}

/** Lines an author can act on. Things that only follow along say it once, as "and N more". */
export const compareMotion = (left, right, names) => {
  const groups = new Map()
  const add = (key, name, a, b) => {
    const group = groups.get(key) ?? { name, a, b, more: 0 }
    if (groups.has(key)) group.more += 1
    groups.set(key, group)
  }
  let same = 0
  const alone = [[], []]
  for (const name of new Set([...Object.keys(left.things), ...Object.keys(right.things)])) {
    const a = left.things[name], b = right.things[name]
    const gone = (thing) => [thing?.appears !== null && thing?.appears !== undefined, thing?.leaves !== null && thing?.leaves !== undefined].join()
    // Standing still in one app and absent in the other is a difference in content, not in movement.
    if (!a || !b) { if (shown(a ?? b) !== STILL || Object.keys((a ?? b).moves).length) alone[a ? 0 : 1].push(name); continue }
    if (gone(a) !== gone(b)) { add(`life ${shown(a)} ${shown(b)}`, `${name}`, shown(a), shown(b)); continue }
    const late = [["appears", a.appears, b.appears], ["is gone", a.leaves, b.leaves]].find(([, x, y]) => x !== null && y - x > 100)
    if (late) add(`late ${late[0]} ${Math.round(late[1] / 40)} ${Math.round(late[2] / 40)}`, name, shown(a), shown(b))
    for (const property of new Set([...Object.keys(a.moves), ...Object.keys(b.moves)])) {
      const x = a.moves[property], y = b.moves[property]
      if (alike(property, x, y)) { same += 1; continue }
      const size = (move) => (move ? `${move.smooth} ${Math.round(move.ms / 40)} ${property in ENOUGH ? Math.round((move.to - move.from) * 10) : `${move.from}${move.to}`}` : "-")
      add(`${property} ${size(x)} ${size(y)}`, `${name} ${property}`, told(x), told(y))
    }
  }
  const lines = []
  for (const { name, a, b, more } of groups.values()) lines.push(`${name}${more ? `, and ${more} more the same way` : ""}`, `  ${names[0].padEnd(5)} ${a}`, `  ${names[1].padEnd(5)} ${b}`)
  alone.forEach((list, index) => { if (list.length) lines.push(`only ${names[index]} has, and moves: ${list.slice(0, 6).join(", ")}${list.length > 6 ? ` and ${list.length - 6} more` : ""}`) })
  return { same, different: groups.size + alone.filter((list) => list.length).length, lines }
}
