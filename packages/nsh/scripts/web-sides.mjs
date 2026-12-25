export function listSharedSides(sides) {
  const all = Object.entries(sides), listed = new Set(all.flatMap(([, side]) => side.needs ?? []))
  const parts = all.flatMap(([, side]) => side.gate ? [side] : [])
  const stem = ({ url }) => url.replace(/^nsh-/, "").replace(/\.[^.]+\.wasm$/, "")
  const reaches = (side, id) => (side.needs ?? []).some((need) => need === id || reaches(sides[need], id))
  const added = []
  for (const [id, side] of all) {
    if (side.gate) continue
    const named = stem(side).split("~").map((name) => parts.find((part) => stem(part) === name))
    const users = named.every(Boolean) || listed.has(id) ? named.filter(Boolean) : parts
    const without = users.filter((part) => !reaches(part, id))
    for (const part of without) part.needs = [...part.needs ?? [], id]
    if (without.length) added.push(side.url)
  }
  return added
}
