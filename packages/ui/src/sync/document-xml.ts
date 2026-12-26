import type { Unzipped } from "fflate"

export type Relationship = { target: string; type: string }
export type Relationships = Map<string, Relationship>

export const normalizeArchivePath = (path: string): string | undefined => {
  const segments: string[] = []
  for (const segment of path.replace(/\\/g, "/").split("/")) {
    if (!segment || segment === ".") continue
    if (segment === "..") {
      if (segments.length === 0) return
      segments.pop()
      continue
    }
    segments.push(segment)
  }
  return segments.join("/")
}

export const resolveArchivePath = (sourcePath: string, target: string): string | undefined => {
  if (target.startsWith("/")) return normalizeArchivePath(target.slice(1))
  const sourceDirectory = sourcePath.includes("/") ? sourcePath.slice(0, sourcePath.lastIndexOf("/") + 1) : ""
  return normalizeArchivePath(`${sourceDirectory}${target}`)
}

const relationshipsPath = (sourcePath: string): string => {
  const index = sourcePath.lastIndexOf("/")
  const directory = index === -1 ? "" : sourcePath.slice(0, index + 1)
  const filename = sourcePath.slice(index + 1)
  return `${directory}_rels/${filename}.rels`
}

const decodeXmlCodePoint = (code: string, radix: number): string => {
  const value = Number.parseInt(code, radix)
  if (value < 0 || value > 0x10FFFF || (value >= 0xD800 && value <= 0xDFFF)) return "�"
  return String.fromCodePoint(value)
}

export const decodeXml = (value: string): string => value
  .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => decodeXmlCodePoint(code, 16))
  .replace(/&#([0-9]+);/g, (_, code: string) => decodeXmlCodePoint(code, 10))
  .replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'")
  .replace(/&amp;/g, "&")

export const attribute = (tag: string, name: string): string | undefined => {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const match = tag.match(new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"))
  return decodeXml(match?.[1] ?? match?.[2] ?? "") || undefined
}

export const tagBlocks = (xml: string, tag: string): string[] => {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return Array.from(xml.matchAll(new RegExp(`<${escaped}\\b[^>]*>[\\s\\S]*?<\\/${escaped}>`, "gi")), (match) => match[0])
}

export const elements = (source: string, tag: string): string[] => {
  const pattern = new RegExp(`<${tag}(?=[\\s/>])[^>]*?\\/>|<${tag}(?=[\\s/>])[^>]*>[\\s\\S]*?<\\/${tag}>`, "gi")
  return Array.from(source.matchAll(pattern), (match) => match[0])
}

const textDecoder = new TextDecoder()
export const xml = (archive: Unzipped, path: string): string => {
  const bytes = archive[path]
  return bytes ? textDecoder.decode(bytes) : ""
}

export const parseRelationships = (archive: Unzipped, sourcePath: string): Relationships => {
  const result: Relationships = new Map()
  const source = xml(archive, relationshipsPath(sourcePath))
  for (const match of source.matchAll(/<Relationship\b[^>]*\/?\s*>/gi)) {
    const id = attribute(match[0], "Id")
    const target = attribute(match[0], "Target")
    if (!id || !target) continue
    result.set(id, { target, type: attribute(match[0], "Type") ?? "" })
  }
  return result
}

export const relationshipTarget = (sourcePath: string, relationships: Relationships, id: string | undefined): string | undefined => {
  if (!id) return
  const relationship = relationships.get(id)
  return relationship ? resolveArchivePath(sourcePath, relationship.target) : undefined
}

export const columnName = (index: number): string => {
  let value = index + 1
  let result = ""
  while (value > 0) {
    value -= 1
    result = String.fromCharCode(65 + (value % 26)) + result
    value = Math.floor(value / 26)
  }
  return result
}

export const columnIndex = (name: string): number => {
  let result = 0
  for (const character of name.toUpperCase()) result = result * 26 + character.charCodeAt(0) - 64
  return result - 1
}

export const unprefixSpreadsheetXml = (source: string): string => {
  const root = source.match(/<([\w.-]+):(worksheet|workbook|sst|styleSheet|table)\b[^>]*>/)
  if (!root) return source
  const prefix = root[1]
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const hasDefault = /\sxmlns\s*=/.test(root[0])
  const declaration = new RegExp(`\\sxmlns:${escapedPrefix}\\s*=\\s*("[^"]*"|'[^']*')`)
  const openRoot = root[0].replace(declaration, (_match, value: string) => (hasDefault ? "" : ` xmlns=${value}`))
  return source.replace(root[0], openRoot).replace(new RegExp(`<(/?)${escapedPrefix}:`, "g"), "<$1")
}
