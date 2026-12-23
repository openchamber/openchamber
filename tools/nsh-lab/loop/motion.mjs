// What moved in one app and not in the other, from two recordings of page-kit's `record`.
const PROPERTIES = ["x", "y", "width", "height", "scale", "opacity", "turn", "color", "background"]
const ENOUGH = { x: 2, y: 2, width: 2, height: 2, scale: 0.02, opacity: 0.05, turn: 4 }

export const AREA = "the area itself"
// Without a frame for this long, something that glided and something that jumped look alike.
const BLIND = 50
/** An app that drew nothing for this long was starved, or stuck: nothing about its movement was measured. */
export const FROZEN = 150

const changed = (property, a, b) => (property in ENOUGH ? Math.abs(a - b) > ENOUGH[property] : a !== b)

/** One property of one thing: from what, to what, when, and whether it went there in steps or at once. */
const trace = (frames, name, property) => {
  const points = frames.map(([at, things]) => [at, things[name]?.[property]])
  const first = points.findIndex(([, value]) => value !== undefined), last = points.findLastIndex(([, value]) => value !== undefined)
  // What arrives or leaves has no height outside its time, so a row that grows and one that pops in read differently.
  // The recorded area has no width or opacity then either: a side panel opens by the one, and how faint a fading panel
  // was in its last frame is chance.
  const empty = property === "height" || (name === AREA && (property === "width" || property === "opacity"))
  const known = points.flatMap(([at, value], index) => (value !== undefined ? [[at, value]] : empty && (index === first - 1 || index === last + 1) ? [[at, 0]] : []))
  if (!known.length) return null
  const from = known[0][1], to = known[known.length - 1][1]
  const steps = known.filter(([, value], index) => index > 0 && value !== known[index - 1][1])
  const between = new Set(steps.map(([, value]) => value).filter((value) => value !== to && value !== from)).size
  const moves = changed(property, from, to) || (property in ENOUGH && steps.some(([, value]) => changed(property, value, to)))
  const start = steps.length ? known[known.indexOf(steps[0]) - 1][0] : 0
  const end = steps.length ? steps[steps.length - 1][0] : 0
  const at = (part) => known.find(([time]) => time >= start + (end - start) * part)?.[1]
  const smooth = moves && between >= 2
  const during = known.filter(([time]) => time >= start && time <= end)
  const blind = Math.max(0, ...during.slice(1).map(([time], index) => time - during[index][0]))
  return { from, to, moves, smooth, blind: moves && !smooth && blind > BLIND ? blind : 0, start, end, ms: end - start, way: [0.25, 0.5, 0.75].map(at) }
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
  const gap = Math.max(0, ...frames.slice(1).map(([at], index) => at - frames[index][0]))
  return { frames: frames.length, gap, ms: frames[frames.length - 1][0], things }
}

/** Which apps drew nothing for so long that this recording says nothing, as text. Empty when it can be compared. */
export const frozen = (recorded) => Object.entries(recorded).filter(([, { gap }]) => gap > FROZEN).map(([kind, { gap }]) => `${kind} drew nothing for ${gap} ms`).join(", ")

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

const inTime = (a, b) => a.smooth === b.smooth && b.start - a.start <= 200 && (!a.smooth || Math.abs(a.ms - b.ms) <= Math.max(80, a.ms * 0.25))

/** Two traces of one movement look the same to a person: both smooth or both at once, about as long, the same way.
 * Few frames fall into the first quarter, where an ease-out is fastest, so it tells little. */
const alike = (property, a, b) => {
  if (!a || !b) return false
  if (!(property in ENOUGH)) return a.smooth === b.smooth && b.start - a.start <= 200 && a.from === b.from && a.to === b.to && (!a.smooth || Math.abs(a.ms - b.ms) <= 80)
  if (!inTime(a, b)) return false
  const size = Math.abs((a.to - a.from) - (b.to - b.from))
  if (size > Math.max(ENOUGH[property], Math.abs(a.to - a.from) * 0.05)) return false
  if (!a.smooth) return true
  const span = Math.abs(a.to - a.from) || 1
  return a.way.every((value, index) => Math.abs((value - a.from) - (b.way[index] - b.from)) <= span * (index ? 0.25 : 0.5) + ENOUGH[property])
}

/** The same movement between other places: in time, the same direction, and each as far along its own way. */
const elsewhere = (property, a, b) => {
  if (!a || !b || !(property in ENOUGH) || !inTime(a, b)) return false
  const spans = [a.to - a.from, b.to - b.from]
  if (!(spans[0] * spans[1] > 0)) return false
  const part = (move, span, index) => (move.way[index] - move.from) / span
  return !a.smooth || a.way.every((_, index) => Math.abs(part(a, spans[0], index) - part(b, spans[1], index)) <= (index ? 0.25 : 0.5) + ENOUGH[property] / Math.min(...spans.map(Math.abs)))
}

/** Lines an author can act on. Things that only follow along say it once, as "and N more". */
export const compareMotion = (left, right, names) => {
  const groups = new Map()
  const add = (key, name, a, b, remarks = []) => {
    const group = groups.get(key) ?? { name, a, b, remarks, more: 0 }
    if (groups.has(key)) group.more += 1
    groups.set(key, group)
  }
  let same = 0, unsure = 0
  const alone = [[], []]
  for (const name of new Set([...Object.keys(left.things), ...Object.keys(right.things)])) {
    const a = left.things[name], b = right.things[name]
    const gone = (thing) => [thing?.appears !== null && thing?.appears !== undefined, thing?.leaves !== null && thing?.leaves !== undefined].join()
    // Standing still in one app and absent in the other is a difference in content, not in movement.
    if (!a || !b) { if (shown(a ?? b) !== STILL || Object.keys((a ?? b).moves).length) alone[a ? 0 : 1].push(name); continue }
    if (gone(a) !== gone(b)) { add(`life ${shown(a)} ${shown(b)}`, `${name}`, shown(a), shown(b)); continue }
    const late = [["appears", a.appears, b.appears], ["is gone", a.leaves, b.leaves]].find(([, x, y]) => x !== null && y - x > 100)
    if (late) add(`late ${late[0]} ${Math.round(late[1] / 40)} ${Math.round(late[2] / 40)}`, name, shown(a), shown(b))
    // Place and size follow a scale. Where only that differs, they would repeat it, once per line. An app that moves
    // something without scaling it does something of its own.
    const scaled = (a.moves.scale || b.moves.scale) && !alike("scale", a.moves.scale, b.moves.scale)
    const unscaled = (thing, move) => move && !thing.moves.scale && (move.smooth || (move.from !== 0 && move.to !== 0))
    for (const property of new Set([...Object.keys(a.moves), ...Object.keys(b.moves)])) {
      const x = a.moves[property], y = b.moves[property]
      if (scaled && ["x", "y", "width", "height"].includes(property) && !unscaled(a, x) && !unscaled(b, y)) continue
      const blind = [x, y].flatMap((move, index) => (move?.blind ? [`${names[index]} drew no frame for ${move.blind} ms here, so a jump and a glide look alike. Unreliable, run it again.`] : []))
      if (blind.length) unsure += 1
      if (alike(property, x, y)) { same += 1; continue }
      const offset = elsewhere(property, x, y)
      const size = (move) => (move ? `${move.smooth} ${Math.round(move.ms / 40)} ${property in ENOUGH ? Math.round((move.to - move.from) * 10) : `${move.from}${move.to}`}` : "-")
      add(`${property} ${offset} ${blind.length} ${size(x)} ${size(y)}`, `${name} ${property}`, told(x), told(y), [...(offset ? ["The movement is the same. Only where it starts or ends differs, which is layout."] : []), ...blind])
    }
  }
  const lines = []
  for (const { name, a, b, remarks, more } of groups.values()) lines.push(`${name}${more ? `, and ${more} more the same way` : ""}`, `  ${names[0].padEnd(5)} ${a}`, `  ${names[1].padEnd(5)} ${b}`, ...remarks.map((remark) => `  ${remark}`))
  alone.forEach((list, index) => {
    if (!list.length) return
    lines.push(`only ${names[index]} has, and moves: ${list.slice(0, 6).join(", ")}${list.length > 6 ? ` and ${list.length - 6} more` : ""}`)
  })
  return { same, different: groups.size + alone.filter((list) => list.length).length, lines, unsure }
}
