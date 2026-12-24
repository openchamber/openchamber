export type AttachmentSource = "paste" | "drop" | "pick" | "large-paste";

export type Attachment = {
  id: number;
  filename: string;
  mimeType: string;
  size: number;
  source: AttachmentSource;
  file?: File;
  text?: string;
  restoredFile?: { url: string; filename: string; draftAttachmentId?: string };
  documentId?: number;
  saveOnSend?: boolean;
  saveCopyOnSend?: boolean;
};

let nextAttachmentId = 1;
export const allocateComposerAttachmentId = (): number => nextAttachmentId++;
export const reserveAttachmentIds = (attachments: readonly Attachment[]) => {
  for (const attachment of attachments) nextAttachmentId = Math.max(nextAttachmentId, attachment.id + 1);
};

export type IncomingFile = {
  name: string;
  mimeType: string;
  size: number;
  file?: File;
  text?: string;
  documentId?: number;
  saveOnSend?: boolean;
  saveCopyOnSend?: boolean;
};

export function dataUrlOf(mime: string, bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let at = 0; at < bytes.length; at += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(at, at + chunkSize));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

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

const GENERIC_IMAGE_BASENAMES = new Set([
  "image", "screenshot", "screen-shot", "clipboard", "pasted-image", "pastedimage", "untitled", "unknown", "file", "blob",
]);

const IMAGE_MIME_EXTENSIONS: Record<string, string> = {
  "image/avif": "avif", "image/bmp": "bmp", "image/gif": "gif", "image/heic": "heic", "image/heif": "heif",
  "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/svg+xml": "svg", "image/tiff": "tiff", "image/webp": "webp",
};

const sanitizeImageName = (name: string) => Array.from(name.replace(/\\/g, "/").split("/").pop() ?? "")
  .map((char) => (char.charCodeAt(0) < 32 || '<>:"/\\|?*[]'.includes(char) ? "-" : char))
  .join("")
  .replace(/\s+/g, " ")
  .replace(/-+/g, "-")
  .trim();

function splitImageName(name: string, mimeType: string) {
  const clean = sanitizeImageName(name);
  const dot = clean.lastIndexOf(".");
  if (dot > 0 && dot < clean.length - 1) {
    const ext = clean.slice(dot + 1).toLowerCase();
    if (/^[a-z0-9]{1,10}$/.test(ext)) return { base: clean.slice(0, dot).trim() || "image", ext };
  }
  return { base: clean || "image", ext: IMAGE_MIME_EXTENSIONS[mimeType.trim().toLowerCase()] ?? "png" };
}

function isGenericImageBase(base: string) {
  const normalized = base.trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  if (GENERIC_IMAGE_BASENAMES.has(normalized)) return true;
  const withoutCopy = normalized.replace(/-\(\d+\)$/g, "");
  if (withoutCopy !== normalized && GENERIC_IMAGE_BASENAMES.has(withoutCopy)) return true;
  return /^(image|file|unknown|untitled|blob)-\d+$/.test(normalized);
}

function nextImageName(base: string, ext: string, used: Set<string>, generic: boolean) {
  for (let index = generic ? 1 : 0; ; index += 1) {
    const stem = generic ? `image-${index}` : index === 0 ? base : `${base}-${index + 1}`;
    const name = `${stem}.${ext}`;
    // A generated name skips any index already used with another extension.
    const taken = generic ? [...used].some((key) => key.startsWith(`${stem}.`)) : used.has(citationKey(name));
    if (!taken) return name;
  }
}

/** Names as the React composer gives them: generic image names become `image-N.<ext>`. */
export function assignAttachmentFilenames(files: readonly { name: string; mimeType: string }[], existing: readonly string[]): string[] {
  const used = new Set(existing.map(citationKey));
  return files.map((file) => {
    let filename: string;
    if (file.mimeType.startsWith("image/")) {
      const { base, ext } = splitImageName(file.name, file.mimeType);
      filename = nextImageName(base, ext, used, isGenericImageBase(base));
    } else {
      [filename] = assignFilenames([file], [...used]);
    }
    used.add(citationKey(filename));
    return filename;
  });
}

export function nextPastedContextFilename(existing: readonly string[]): string {
  const used = new Set(existing.map(citationKey));
  for (let index = 1; ; index += 1) {
    const name = `pasted-context-${index}.txt`;
    if (!used.has(name)) return name;
  }
}

export const citationOf = (filename: string) => `[${filename}]`;

export function citationsIn(text: string, pool: readonly Attachment[]): Attachment[] {
  if (pool.length === 0 || text.indexOf("[") === -1) return [];
  const cited = new Set<string>();
  for (const match of text.matchAll(/\[([^\]\n]+)\]/g)) cited.add(citationKey(match[1]));
  const isCited = (attachment: Attachment) => cited.has(citationKey(attachment.filename));
  const documents = new Set(pool.filter(isCited).map((attachment) => attachment.documentId));
  return pool.filter((attachment) => isCited(attachment) || (attachment.documentId !== undefined && documents.has(attachment.documentId)));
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
