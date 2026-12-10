import type { Attachment } from "./attachments";

export type HistoryDraft = { text: string; attachments: Attachment[] };

export class DraftHistory {
  private readonly entries: HistoryDraft[];
  private index: number | null = null;
  private before: HistoryDraft = { text: "", attachments: [] };

  constructor(initial: readonly string[]) {
    this.entries = initial.filter((text) => text.trim().length > 0).map((text) => ({ text, attachments: [] }));
  }

  clear(): void {
    this.entries.length = 0;
    this.index = null;
    this.before = { text: "", attachments: [] };
  }

  sent(draft: HistoryDraft): void {
    this.index = null;
    const previous = this.entries.at(-1);
    if (draft.text === previous?.text && draft.attachments.length === 0 && previous.attachments.length === 0) return;
    this.entries.push(draft);
  }

  canStep(draft: string): boolean {
    if (this.index !== null) return draft === this.entries[this.index].text;
    return draft.length === 0 && this.entries.length > 0;
  }

  step(direction: -1 | 1, draft: HistoryDraft): HistoryDraft | null {
    if (this.index === null) {
      if (direction === 1 || this.entries.length === 0) return null;
      this.before = draft;
      this.index = this.entries.length - 1;
      return this.entries[this.index];
    }
    const next = this.index + direction;
    if (next < 0) return null;
    if (next >= this.entries.length) {
      this.index = null;
      return this.before;
    }
    this.index = next;
    return this.entries[next];
  }

  edited(value: string): void {
    if (this.index !== null && value !== this.entries[this.index].text) this.index = null;
  }
}
