import { describe, expect, test } from "bun:test"
import { ChildLinkMap, type ChildLink } from "./session-child-links"

const native = (parentID: string, archived = false): ChildLink => ({ parentID, archived, linked: false })
const linked = (parentID: string): ChildLink => ({ parentID, archived: false, linked: true })

const readMap = (entries: Record<string, ChildLink>): ChildLinkMap => {
  const map = new ChildLinkMap()
  map.beginRead()
  map.finishRead(new Map(Object.entries(entries)))
  return map
}

describe("child link map", () => {
  test("a child created while the map is read is linked by the answer that missed it", () => {
    const map = new ChildLinkMap()
    map.beginRead()
    map.apply({ kind: "set", childId: "late", link: native("root") })
    map.finishRead(new Map([["early", native("root")]]))

    expect(map.childrenOf("root")).toEqual(["early", "late"])
  })

  test("a child deleted while the map is read stays deleted after the answer", () => {
    const map = new ChildLinkMap()
    map.beginRead()
    map.apply({ kind: "remove", childId: "gone" })
    map.finishRead(new Map([["gone", native("root")], ["kept", native("root")]]))

    expect(map.childrenOf("root")).toEqual(["kept"])
    expect(map.parentOf("gone")).toBeNull()
  })

  test("a failed read keeps the map it had and is not ready", () => {
    const map = new ChildLinkMap()
    map.beginRead()
    expect(map.finishRead(null)).toBe(false)
    expect(map.ready).toBe(false)

    const loaded = readMap({ child: native("root") })
    loaded.beginRead()
    expect(loaded.finishRead(null)).toBe(false)
    expect(loaded.ready).toBe(true)
    expect(loaded.childrenOf("root")).toEqual(["child"])
  })

  test("taking over an operator child unlinks it, a subagent keeps its parent", () => {
    const map = readMap({ worker: linked("root"), subagent: native("root") })
    map.apply({ kind: "unlink", childId: "worker" })
    map.apply({ kind: "unlink", childId: "subagent" })

    expect(map.parentOf("worker")).toBeNull()
    expect(map.childrenOf("root")).toEqual(["subagent"])
  })

  test("a new parent moves the child between parents", () => {
    const map = readMap({ worker: linked("old") })
    map.apply({ kind: "set", childId: "worker", link: linked("new") })

    expect(map.childrenOf("old")).toEqual([])
    expect(map.childrenOf("new")).toEqual(["worker"])
  })

  test("archiving keeps the link and records the state", () => {
    const map = readMap({ child: native("root") })
    map.apply({ kind: "archive", childId: "child", archived: true })

    expect(map.get("child")).toEqual(native("root", true))
    expect(map.childrenOf("root")).toEqual(["child"])
  })

  test("a move during a map read keeps the child's current directory", () => {
    const child = { ...native("root"), directory: "/old" }
    const map = readMap({ child })
    map.beginRead()
    map.apply({ kind: "move", childId: "child", directory: "/new" })
    map.finishRead(new Map([["child", child]]))

    expect(map.get("child")).toEqual({ ...child, directory: "/new" })
    expect(map.childrenOf("root")).toEqual(["child"])
  })

  test("a metadata link update preserves the directory and archive state from the index", () => {
    const old = { ...linked("before"), directory: "/old" }
    const current = { ...old, directory: "/new", archived: true }
    const map = readMap({ child: old })
    map.beginRead()
    map.apply({ kind: "link", childId: "child", parentID: "after", directory: "/old", archived: false })
    map.finishRead(new Map([["child", current]]))

    expect(map.get("child")).toEqual({ ...current, parentID: "after" })
  })
})
