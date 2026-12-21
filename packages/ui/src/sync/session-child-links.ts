export type ChildLink = { parentID: string; directory?: string; archived: boolean; linked: boolean }

export type ChildLinkChange =
  | { kind: "set"; childId: string; link: ChildLink }
  | { kind: "link"; childId: string; parentID: string; directory?: string; archived: boolean }
  | { kind: "remove"; childId: string }
  | { kind: "unlink"; childId: string }
  | { kind: "archive"; childId: string; archived: boolean }
  | { kind: "move"; childId: string; directory: string }

export class ChildLinkMap {
  private links = new Map<string, ChildLink>()
  private byParent = new Map<string, string[]>()
  private pending: ChildLinkChange[] | null = null
  private loaded = false

  get ready(): boolean {
    return this.loaded
  }

  get size(): number {
    return this.links.size
  }

  get(childId: string): ChildLink | undefined {
    return this.links.get(childId)
  }

  parentOf(childId: string): string | null {
    return this.links.get(childId)?.parentID ?? null
  }

  childrenOf(parentId: string): readonly string[] {
    return this.byParent.get(parentId) ?? []
  }

  beginRead(): void {
    this.pending = []
  }

  finishRead(entries: ReadonlyMap<string, ChildLink> | null): boolean {
    const pending = this.pending ?? []
    this.pending = null
    if (!entries) return false
    this.links = new Map()
    this.byParent = new Map()
    for (const [childId, link] of entries) this.put(childId, link)
    for (const change of pending) this.change(change)
    this.loaded = true
    return true
  }

  apply(change: ChildLinkChange): void {
    this.pending?.push(change)
    this.change(change)
  }

  private change(change: ChildLinkChange): void {
    const current = this.links.get(change.childId)
    if (change.kind === "set") this.put(change.childId, change.link)
    else if (change.kind === "link" && (!current || current.linked)) this.put(change.childId, {
      parentID: change.parentID,
      directory: current?.directory ?? change.directory,
      archived: current?.archived ?? change.archived,
      linked: true,
    })
    else if (change.kind === "remove" || (change.kind === "unlink" && current?.linked)) this.drop(change.childId)
    else if (change.kind === "archive" && current) this.links.set(change.childId, { ...current, archived: change.archived })
    else if (change.kind === "move" && current) this.links.set(change.childId, { ...current, directory: change.directory })
  }

  private put(childId: string, link: ChildLink): void {
    if (this.links.get(childId)?.parentID !== link.parentID) this.drop(childId)
    if (!this.links.has(childId)) {
      const siblings = this.byParent.get(link.parentID)
      if (siblings) siblings.push(childId)
      else this.byParent.set(link.parentID, [childId])
    }
    this.links.set(childId, link)
  }

  private drop(childId: string): void {
    const link = this.links.get(childId)
    if (!link) return
    this.links.delete(childId)
    const siblings = this.byParent.get(link.parentID)?.filter((id) => id !== childId) ?? []
    if (siblings.length > 0) this.byParent.set(link.parentID, siblings)
    else this.byParent.delete(link.parentID)
  }
}
