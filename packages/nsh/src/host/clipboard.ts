import { Clipboard } from "nsh";

type ClipboardItemData = string | Blob | PromiseLike<string | Blob>;

const SUPPORTED_TYPES = ["text/plain", "text/html", "image/png"];

const notAllowed = (message: string) => new DOMException(message, "NotAllowedError");

class HostClipboardItem {
  readonly #data: Record<string, ClipboardItemData>;
  readonly presentationStyle = "unspecified";

  constructor(items: Record<string, ClipboardItemData>) {
    this.#data = { ...items };
  }

  get types(): string[] {
    return Object.keys(this.#data);
  }

  async getType(type: string): Promise<Blob> {
    if (!(type in this.#data)) throw new DOMException(`The type '${type}' was not found`, "NotFoundError");
    const value = await this.#data[type];
    return value instanceof Blob ? value : new Blob([value], { type });
  }

  static supports(type: string): boolean {
    return SUPPORTED_TYPES.includes(type);
  }
}

async function dataUrl(blob: Blob, type: string): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x2000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x2000));
  return `data:${type};base64,${btoa(binary)}`;
}

export async function writeClipboardItems(items: readonly HostClipboardItem[]): Promise<void> {
  if (items.length !== 1) throw notAllowed("Support for multiple ClipboardItems is not implemented.");
  const [item] = items;
  const unsupported = item.types.find((type) => !HostClipboardItem.supports(type));
  if (unsupported) throw notAllowed(`Type ${unsupported} not supported on write.`);

  if (item.types.includes("image/png")) {
    const source = await dataUrl(await item.getType("image/png"), "image/png");
    await Clipboard.writeImage(source).catch((error: Error) => {
      throw notAllowed(`The clipboard refused the image: ${error.message}`);
    });
    return;
  }

  const read = async (type: string) => (item.types.includes(type) ? (await item.getType(type)).text() : null);
  const html = await read("text/html");
  const text = (await read("text/plain")) ?? "";
  const written = await Clipboard.write({ text, html }).catch((error: Error) => {
    throw notAllowed(`The clipboard refused the item: ${error.message}`);
  });
  if (written === "failed") throw notAllowed("The clipboard refused the item.");
}

if (!("ClipboardItem" in globalThis)) Object.defineProperty(globalThis, "ClipboardItem", { value: HostClipboardItem, writable: true, configurable: true });

declare global {
  var ClipboardItem: typeof HostClipboardItem;
}
