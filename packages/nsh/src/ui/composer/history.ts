// The composer's prompt history: React's useMessageHistory state (stepOlder, stepNewer, jumpToEntry,
// syncHistoryState from components/chat/composer/state/useMessageHistory.ts) over the values a host
// gives (the chat composer: the session's prompts and the persisted input history, as React's
// useComposerHistoryValues builds them), or over the drafts sent from this composer when no host does.
import {
  createHistoryState,
  jumpToEntry,
  resetHistoryState,
  stepNewer,
  stepOlder,
  syncHistoryState,
  type HistoryState,
  type MessageHistoryValue,
} from "@/components/chat/composer/state/useMessageHistory";

import type { Attachment } from "./attachments";

export type HistoryDraft = MessageHistoryValue<Attachment>;

/** What a host gives: the values, oldest first, and an identity that changes with their scope. */
export type HistorySource = () => { readonly values: readonly HistoryDraft[]; readonly identity: string };

const LOCAL = "local";

export class DraftHistory {
  private local: HistoryDraft[] = [];
  private state: HistoryState<Attachment> = createHistoryState<Attachment>([], LOCAL);

  constructor(private readonly source?: HistorySource) {}

  private values(): { values: readonly HistoryDraft[]; identity: string } {
    return this.source?.() ?? { values: this.local, identity: LOCAL };
  }

  private synced(): readonly HistoryDraft[] {
    const { values, identity } = this.values();
    this.state = syncHistoryState(this.state, values, identity);
    return values;
  }

  clear(): void {
    this.local = [];
    this.state = createHistoryState<Attachment>(this.values().values, this.values().identity);
  }

  sent(draft: HistoryDraft): void {
    if (!this.source) {
      const previous = this.local.at(-1);
      const same = draft.text === previous?.text && draft.attachments.length === 0 && previous.attachments.length === 0;
      if (!same && draft.text.trim().length > 0) this.local = [...this.local, draft];
    }
    this.state = resetHistoryState(this.state, this.synced());
  }

  /** Arrow keys step while the draft is empty, or still shows the entry they stepped to. */
  canStep(draft: string): boolean {
    const values = this.synced();
    const { cursor, overlays } = this.state;
    if (cursor === values.length) return draft.length === 0 && values.length > 0;
    return draft === (overlays.get(cursor) ?? values[cursor])?.text;
  }

  step(direction: -1 | 1, draft: HistoryDraft): HistoryDraft | null {
    const values = this.synced();
    const next = direction === -1 ? stepOlder(this.state, values, draft) : stepNewer(this.state, values, draft);
    if (next.value === null) return null;
    this.state = next.state;
    return next.value;
  }

  /** React's jumpTo: the history search's pick, when the entry at `index` is still `expected`. */
  jumpTo(index: number, draft: HistoryDraft, expected: HistoryDraft): HistoryDraft | null {
    const values = this.synced();
    const next = jumpToEntry(this.state, values, index, draft, expected);
    this.state = next.state;
    return next.value;
  }

  /** An edit away from the entry shown ends the browsing; the next step starts from the newest. */
  edited(value: string): void {
    const values = this.synced();
    const { cursor, overlays } = this.state;
    if (cursor !== values.length && value !== (overlays.get(cursor) ?? values[cursor])?.text) {
      this.state = resetHistoryState(this.state, values);
    }
  }
}
