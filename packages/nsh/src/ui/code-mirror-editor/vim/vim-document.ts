class VimText {
  nodeType = 3;
  constructor(public textContent: string) {}
}

class VimElement {
  nodeType = 1;
  style: Record<string, string> = {};
  childNodes: (VimElement | VimText)[] = [];
  constructor(public tagName: string) {}
  get textContent(): string {
    return this.childNodes.map((child) => child.textContent).join("");
  }
  appendChild(child: VimElement | VimText) {
    this.childNodes.push(child);
    return child;
  }
  setAttribute() {}
}

const vimDocument = {
  createElement: (tagName: string) => new VimElement(tagName),
  createTextNode: (text: string) => new VimText(String(text)),
};

export type VimPromptParts = { prefix: string; desc: string };

type VimNode = { textContent: string | null; tagName?: string; childNodes?: ArrayLike<VimNode> };

const isInput = (node: VimNode) => node.tagName?.toLowerCase() === "input";

export const promptParts = (template: VimNode): VimPromptParts | null => {
  const [label, desc] = Array.from(template.childNodes ?? []);
  if (!label || !Array.from(label.childNodes ?? []).some(isInput)) return null;
  return { prefix: label.textContent ?? "", desc: desc?.textContent ?? "" };
};

export function withVimDocument<T>(run: () => T): T {
  const before = Object.getOwnPropertyDescriptor(globalThis, "document");
  if (before && !before.configurable) return run();
  Object.defineProperty(globalThis, "document", { value: vimDocument, configurable: true, writable: true });
  try {
    return run();
  } finally {
    if (before) Object.defineProperty(globalThis, "document", before);
    else Reflect.deleteProperty(globalThis, "document");
  }
}
