export type AttachmentSource = "paste" | "drop" | "pick" | "large-paste";

export type Attachment = {
  id: number;
  filename: string;
  mimeType: string;
  size: number;
  source: AttachmentSource;
  uri?: string;
  file?: File;
  text?: string;
};

export type IncomingFile = {
  name: string;
  mimeType: string;
  size: number;
  uri?: string;
  file?: File;
  text?: string;
};

const citationKey = (filename: string) => filename.trim().toLowerCase();

const nextFreeName = (name: string, used: Set<string>) => {
  if (!used.has(citationKey(name))) return name;
  const lastDot = name.lastIndexOf(".");
  const base = lastDot > 0 ? name.slice(0, lastDot) : name;
  const ext = lastDot > 0 ? name.slice(lastDot) : "";
  let index = 2;
  while (used.has(citationKey(`${base}-${index}${ext}`))) index += 1;
  return `${base}-${index}${ext}`;
};

export function assignFilenames(files: readonly { name: string }[], existing: readonly string[]): string[] {
  const used = new Set(existing.map(citationKey));
  return files.map((file) => {
    const filename = nextFreeName(file.name.replace(/\[/g, "(").replace(/\]/g, ")").trim() || "file", used);
    used.add(citationKey(filename));
    return filename;
  });
}

export const citationOf = (filename: string) => `[${filename}]`;

export function citationsIn(text: string, pool: readonly Attachment[]): Attachment[] {
  if (pool.length === 0 || text.indexOf("[") === -1) return [];
  const cited = new Set<string>();
  for (const match of text.matchAll(/\[([^\]\n]+)\]/g)) cited.add(citationKey(match[1]));
  return pool.filter((attachment) => cited.has(citationKey(attachment.filename)));
}

export function basename(path: string): string {
  const clean = path.replace(/\/+$/, "");
  const slash = clean.lastIndexOf("/");
  return slash === -1 ? clean : clean.slice(slash + 1);
}

export function pathOfFileUri(uri: string): string {
  if (!uri.startsWith("file://")) return uri;
  try {
    return decodeURIComponent(uri.slice("file://".length));
  } catch {
    return uri.slice("file://".length);
  }
}

const EXTENSION_TYPES = new Map(
  Object.entries({
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    heic: "image/heic",
    pdf: "application/pdf",
    txt: "text/plain",
    md: "text/markdown",
    json: "application/json",
    ts: "text/plain",
    tsx: "text/plain",
  }),
);

export function mimeTypeOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return (dot === -1 ? undefined : EXTENSION_TYPES.get(name.slice(dot + 1).toLowerCase())) ?? "application/octet-stream";
}

export const isImage = (attachment: Pick<Attachment, "mimeType">) => attachment.mimeType.startsWith("image/");
