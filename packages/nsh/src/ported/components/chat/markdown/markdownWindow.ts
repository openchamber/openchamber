import { context } from "nsh";
import type { ViewRef } from "nsh";

export const BLOCK_INDEX = "data-oc-block-index";
export const BLOCK_KEY = "data-oc-block-key";

export type BlockSize = { height: number; start: number; end: number };

export type MarkdownBlockLayout = BlockSize & {
  index: number;
  key: string;
  top: number;
  placeholder?: boolean;
  playing?: boolean;
};

export type MarkdownWindowLayout = {
  width: number;
  viewport: { top: number; height: number };
  blocks: readonly MarkdownBlockLayout[];
};

export type MarkdownWindowSource = {
  read: () => MarkdownWindowLayout | null;
  subscribe: (update: () => void) => () => void;
};

type Selection = { start: number | null; end: number | null };
type Registration = { owner: MarkdownWindow; index?: number };

const INITIAL_BLOCKS = 24;
const windows = new WeakMap<ViewRef, Registration>();

export const blockKey = (index: number, content: string): string => {
  let hash = 5381;
  for (let position = 0; position < content.length; position += 1) hash = ((hash << 5) + hash + content.charCodeAt(position)) | 0;
  return `${index}:${content.length}:${hash >>> 0}`;
};

export class MarkdownWindow {
  private attached = false;
  private source: MarkdownWindowSource | undefined;
  private near: Set<number> | null = null;
  private pins = new Map<number, number>();
  private holds = 0;
  private selecting = false;
  private selectionRelease: (() => void) | null = null;
  private sizes = new Map<string, BlockSize>();
  private kept = new Set<string>();
  private listeners = new Set<() => void>();
  private registrations = new Map<ViewRef, Registration>();
  private stop: (() => void) | undefined;
  charsPerLine = 80;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  isRendered(index: number): boolean {
    if (!this.attached) return index < INITIAL_BLOCKS;
    if (!this.source || this.holds > 0 || this.pins.has(index)) return true;
    return this.near?.has(index) ?? index < INITIAL_BLOCKS;
  }

  size(key: string): BlockSize | undefined {
    return this.sizes.get(key);
  }

  attach(container: ViewRef, source?: MarkdownWindowSource) {
    this.detach();
    this.attached = true;
    this.source = source;
    this.associate(container);
    if (source) this.stop = source.subscribe(() => this.update());
    this.refresh();
    this.notify();
  }

  associate(ref: ViewRef, index?: number): () => void {
    if (!this.attached) return () => undefined;
    const registration = { owner: this, index };
    this.registrations.set(ref, registration);
    windows.set(ref, registration);
    return () => {
      if (this.registrations.get(ref) === registration) this.registrations.delete(ref);
      if (windows.get(ref) === registration) windows.delete(ref);
    };
  }

  detach() {
    const stop = this.stop;
    this.stop = undefined;
    for (const [ref, registration] of this.registrations) {
      if (windows.get(ref) === registration) windows.delete(ref);
    }
    this.registrations.clear();
    this.attached = false;
    this.source = undefined;
    this.near = null;
    this.selecting = false;
    const release = this.selectionRelease;
    this.selectionRelease = null;
    stop?.();
    release?.();
  }

  hold(index: number | undefined, _sync = false): () => void {
    const release = this.acquire(index);
    this.notify();
    return release;
  }

  private acquire(index: number | undefined): () => void {
    if (index === undefined) this.holds += 1;
    else this.pins.set(index, (this.pins.get(index) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (index === undefined) this.holds -= 1;
      else {
        const count = this.pins.get(index) ?? 0;
        if (count > 1) this.pins.set(index, count - 1);
        else this.pins.delete(index);
      }
      this.refresh();
      this.notify();
    };
  }

  keepBlock(key: string) {
    this.kept.add(key);
  }

  setSelection(selection: Selection | null) {
    if (!this.attached) return;
    const selecting = this.selecting;
    this.selecting = selection !== null;
    if (selection && !this.selectionRelease && this.spansUnmounted(selection)) {
      this.selectionRelease = this.acquire(undefined);
      this.notify();
    } else if (!selection) {
      const release = this.selectionRelease;
      this.selectionRelease = null;
      if (release) release();
      else if (selecting) this.update();
    }
  }

  update() {
    if (this.refresh()) this.notify();
  }

  private refresh(): boolean {
    const layout = this.source?.read();
    if (!layout) return false;
    const { viewport, width, blocks } = layout;
    const charsPerLine = width > 0 ? Math.max(20, Math.round(width / 7.5)) : this.charsPerLine;
    const widthChanged = charsPerLine !== this.charsPerLine;
    this.charsPerLine = charsPerLine;
    if (viewport.height <= 0) return widthChanged;
    const from = viewport.top - viewport.height;
    const to = viewport.top + 2 * viewport.height;
    let low = 0;
    let high = blocks.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const block = blocks[middle];
      if (block.top + block.height < from) low = middle + 1;
      else high = middle;
    }
    const next = new Set<number>();
    for (let index = low; index < blocks.length && blocks[index].top <= to; index += 1) next.add(blocks[index].index);
    if (this.selecting && this.near) for (const index of this.near) next.add(index);
    if (this.holds === 0) {
      for (const block of blocks) {
        if (block.placeholder || next.has(block.index) || this.pins.has(block.index)) continue;
        if (block.playing || this.kept.has(block.key)) next.add(block.index);
        else {
          const size = this.sizes.get(block.key);
          if (!size || size.height !== block.height || size.start !== block.start || size.end !== block.end) {
            this.sizes.set(block.key, { height: block.height, start: block.start, end: block.end });
          }
        }
      }
    }
    const previous = this.near;
    this.near = next;
    return widthChanged || previous === null || next.size !== previous.size || [...next].some((index) => !previous.has(index));
  }

  private spansUnmounted({ start, end }: Selection): boolean {
    if (start === null || end === null) return this.source?.read()?.blocks.some((block) => block.placeholder === true) ?? false;
    const first = Math.min(start, end);
    const last = Math.max(start, end);
    for (let index = first; index <= last; index += 1) if (!this.isRendered(index)) return true;
    return false;
  }

  private notify() {
    for (const listener of this.listeners) listener();
  }
}

export const hasMarkdownWindow = (element: ViewRef): boolean => windows.has(element);

export const holdMarkdownBlocks = (element: ViewRef, options: { block?: ViewRef; sync?: boolean } = {}): (() => void) => {
  const registration = windows.get(element);
  if (!registration) return () => undefined;
  const block = options.block ? windows.get(options.block) : undefined;
  const index = block?.owner === registration.owner ? block.index : undefined;
  return registration.owner.hold(index, options.sync);
};

export const MarkdownWindowContext = context<MarkdownWindow | null>(null);
