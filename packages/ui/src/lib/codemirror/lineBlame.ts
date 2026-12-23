import { ChangeSet, StateEffect, StateField, Text, type ChangeDesc, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, showTooltip, type DecorationSet, type Tooltip } from '@codemirror/view';
import type { GitBlameCommit, GitBlameResult } from '@/lib/gitBlameApi';
import { buttonVariants } from '@/components/ui/button-variants';
import { holdGlassRedrawGuard } from '@/lib/glassRedrawGuard';
import { getCurrentIntlLocale } from '@/lib/i18n';
import { computeGitHunks } from './gitChangeGutter';

type BlameSource = { doc: Text; commits: readonly (GitBlameCommit | null)[] };
type SourceLines = readonly (number | null)[];
type BlameCard = { line: number; commit: GitBlameCommit; description: string };

type LineBlameLabels = { uncommitted: string; messageFailed: string; openCommit: string; copySha: string; formatDate: (authorTime: number) => string };
type LineBlameActions = { openCommit: (hash: string) => void; copySha: (hash: string) => void; loadBody: (hash: string) => Promise<string> };

export const setLineBlame = StateEffect.define<{ blame: GitBlameResult; baseline: string } | null>();
const openCard = StateEffect.define<BlameCard | null>();

const restoreSourceLines = (lines: (number | null)[], source: Text, doc: Text): void => {
  for (let start = 0; start < lines.length; start += 1) {
    if (lines[start] !== null) continue;
    let end = start;
    while (end < lines.length && lines[end] === null) end += 1;
    const next = end;
    let first = (lines[start - 1] ?? 0) + 1;
    let last = (lines[next] ?? source.lines + 1) - 1;
    const same = (sourceLine: number, index: number) => source.line(sourceLine).text === doc.line(index + 1).text;
    while (start < end && first <= last && same(first, start)) lines[start++] = first++;
    while (start < end && first <= last && same(last, end - 1)) lines[--end] = last--;
    start = next;
  }
};

const mapSourceLines = (lines: SourceLines, source: Text, changes: ChangeDesc, oldDoc: Text, newDoc: Text): SourceLines => {
  const next: (number | null)[] = [];
  let oldLine = 1;
  changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    const firstOld = Math.max(oldLine, oldDoc.lineAt(fromA).number);
    const lastOld = oldDoc.lineAt(toA).number;
    const firstNew = next.length + 1 + firstOld - oldLine;
    const lastNew = newDoc.lineAt(toB).number;
    while (oldLine < firstOld) next.push(lines[oldLine++ - 1] ?? null);
    const oldCount = lastOld - firstOld + 1;
    const newCount = lastNew - firstNew + 1;
    const same = (oldOffset: number, newOffset: number) => oldDoc.line(firstOld + oldOffset).text === newDoc.line(firstNew + newOffset).text;
    let prefix = 0;
    while (prefix < oldCount && prefix < newCount && same(prefix, prefix)) prefix += 1;
    let suffix = 0;
    while (suffix < oldCount - prefix && suffix < newCount - prefix && same(oldCount - 1 - suffix, newCount - 1 - suffix)) suffix += 1;
    for (let offset = 0; offset < newCount; offset += 1) {
      const kept = offset < prefix ? offset : offset >= newCount - suffix ? oldCount - (newCount - offset) : -1;
      next.push(kept === -1 ? null : lines[firstOld - 1 + kept] ?? null);
    }
    oldLine = Math.max(oldLine, lastOld + 1);
  });
  while (oldLine <= oldDoc.lines) next.push(lines[oldLine++ - 1] ?? null);
  restoreSourceLines(next, source, newDoc);
  return next;
};

const changesSince = (baseline: string, current: string): ChangeSet => {
  let delta = 0;
  return ChangeSet.of(computeGitHunks(baseline, current).map((hunk) => {
    const from = hunk.from - delta;
    delta += hunk.to - hunk.from - hunk.original.length;
    return { from, to: from + hunk.original.length, insert: current.slice(hunk.from, hunk.to) };
  }), baseline.length);
};

type BlameState = { source: BlameSource; lines: SourceLines };

const alignBlame = (blame: GitBlameResult, readText: string, doc: Text): BlameState | null => {
  if (blame.kind !== 'blame') return null;
  const baseline = readText.replace(/\r\n?/g, '\n');
  const baseDoc = Text.of(baseline.split('\n'));
  if (blame.lines.length !== (baseline.endsWith('\n') ? baseDoc.lines - 1 : baseDoc.lines)) return null;
  const commits = Array.from({ length: baseDoc.lines }, (_, index) => blame.commits[blame.lines[index] ?? -1] ?? null);
  const current = doc.toString();
  const lines = commits.map((_, index) => index + 1);
  return {
    source: { doc: baseDoc, commits },
    lines: current === baseline ? lines : mapSourceLines(lines, baseDoc, changesSince(baseline, current), baseDoc, doc),
  };
};

const blameField = StateField.define<BlameState | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setLineBlame)) return effect.value ? alignBlame(effect.value.blame, effect.value.baseline, transaction.state.doc) : null;
    }
    return value && transaction.docChanged
      ? { ...value, lines: mapSourceLines(value.lines, value.source.doc, transaction.changes, transaction.startState.doc, transaction.state.doc) }
      : value;
  },
});

export const blameOfLine = (state: EditorState, line: number): GitBlameCommit | null => {
  const blame = state.field(blameField, false);
  const sourceLine = blame?.lines[line - 1];
  return blame && sourceLine ? blame.source.commits[sourceLine - 1] ?? null : null;
};

const stillNames = (state: EditorState, { line, commit }: { line: number; commit: GitBlameCommit }) => (
  blameOfLine(state, line)?.hash === commit.hash
);

const cardField = StateField.define<BlameCard | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(openCard)) return effect.value;
    }
    if (!value || transaction.docChanged || transaction.selection) return null;
    return stillNames(transaction.state, value) ? value : null;
  },
});

const relativeTime = (authorTime: number): string => {
  const seconds = Math.round(authorTime - Date.now() / 1000);
  const format = new Intl.RelativeTimeFormat(getCurrentIntlLocale(), { numeric: 'auto' });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['year', 31_536_000], ['month', 2_592_000], ['week', 604_800], ['day', 86_400], ['hour', 3_600], ['minute', 60]];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return format.format(0, 'minute');
};

class BlameNote extends WidgetType {
  constructor(readonly text: string, readonly opensCard: boolean) {
    super();
  }

  eq(other: BlameNote): boolean {
    return other.text === this.text && other.opensCard === this.opensCard;
  }

  toDOM(): HTMLElement {
    const note = document.createElement('span');
    note.className = 'cm-line-blame';
    note.dir = 'auto';
    note.textContent = this.text;
    if (this.opensCard) {
      note.tabIndex = 0;
      note.setAttribute('role', 'button');
      note.setAttribute('aria-haspopup', 'dialog');
    }
    return note;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const cardButton = (label: string, onClick: () => void): HTMLButtonElement => {
  const button = element('button', buttonVariants({ variant: 'ghost', size: 'xs' }), label);
  button.type = 'button';
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', onClick);
  return button;
};

const blameCard = ({ commit, description }: BlameCard, labels: LineBlameLabels, actions: LineBlameActions): HTMLElement => {
  const wrapper = element('div', 'cm-line-blame-card');
  wrapper.dir = document.documentElement.dir;
  wrapper.setAttribute('role', 'dialog');
  wrapper.setAttribute('aria-label', commit.summary);
  const card = element('div', 'cm-line-blame-card-body oc-glass-popover oc-glass-floating');
  const heading = element('div', 'cm-line-blame-card-heading');
  const author = element('bdi', 'cm-line-blame-card-author', commit.author);
  const sha = element('bdi', 'cm-line-blame-card-sha', commit.hash.slice(0, 8));
  heading.append(author, ` · ${labels.formatDate(commit.authorTime)} · `, sha);
  const body = element('div', 'cm-line-blame-card-message');
  body.tabIndex = 0;
  body.append(element('div', 'cm-line-blame-card-summary', commit.summary));
  if (description) body.append(element('div', 'cm-line-blame-card-description', description));
  for (const text of body.children) text.setAttribute('dir', 'auto');
  const buttons = element('div', 'cm-line-blame-card-actions');
  buttons.append(
    cardButton(labels.openCommit, () => actions.openCommit(commit.hash)),
    cardButton(labels.copySha, () => actions.copySha(commit.hash)),
  );
  card.append(heading, body, buttons);
  wrapper.append(card);
  return wrapper;
};

const isOver = (target: EventTarget | null, selector: string): boolean => (
  target instanceof Element && target.closest(selector) !== null
);

const cardOpener = (labels: LineBlameLabels, actions: LineBlameActions) => ViewPlugin.define((view) => {
  let pending: { line: number; commit: GitBlameCommit } | null = null;
  let pinned = false;
  let takesFocus = false;
  let cardFocused = false;
  const focusCard = () => {
    takesFocus = false;
    view.dom.querySelector<HTMLElement>('.cm-line-blame-card button')?.focus({ preventScroll: true });
  };
  const open = () => {
    if (pending || view.state.field(cardField)) return;
    const line = view.state.doc.lineAt(view.state.selection.main.head).number;
    const commit = blameOfLine(view.state, line);
    if (!commit) return;
    const request = { line, commit };
    pending = request;
    void actions.loadBody(commit.hash).catch(() => labels.messageFailed).then((text) => {
      if (pending !== request) return;
      pending = null;
      view.dispatch({ effects: openCard.of({ ...request, description: text.trim() }) });
      if (takesFocus) focusCard();
    });
  };
  const pin = () => {
    open();
    pinned = pending !== null || view.state.field(cardField) !== null;
  };
  const reset = () => {
    pending = null;
    pinned = false;
    takesFocus = false;
  };
  const close = () => {
    reset();
    if (view.state.field(cardField)) view.dispatch({ effects: openCard.of(null) });
  };
  const move = (event: MouseEvent) => {
    if (isOver(event.target, '.cm-line-blame')) open();
    else if (!pinned && !isOver(event.target, '.cm-line-blame-card')) close();
  };
  const leave = () => {
    if (!pinned) close();
  };
  const press = (event: MouseEvent) => {
    if (isOver(event.target, '.cm-line-blame')) event.preventDefault();
  };
  const click = (event: MouseEvent) => {
    if (!isOver(event.target, '.cm-line-blame')) return;
    if (pinned) {
      close();
      return;
    }
    pin();
  };
  const pressOutside = (event: Event) => {
    if (!isOver(event.target, '.cm-line-blame, .cm-line-blame-card')) close();
  };
  const keydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && (pending || view.state.field(cardField))) {
      event.preventDefault();
      event.stopPropagation();
      close();
      view.focus();
    } else if ((event.key === 'Enter' || event.key === ' ') && isOver(event.target, '.cm-line-blame')) {
      event.preventDefault();
      pin();
      takesFocus = pending !== null;
      if (view.state.field(cardField)) focusCard();
    }
  };
  const focusIn = (event: FocusEvent) => {
    cardFocused = isOver(event.target, '.cm-line-blame-card');
  };
  const focusOut = (event: FocusEvent) => {
    if (!cardFocused || !event.relatedTarget || isOver(event.relatedTarget, '.cm-line-blame-card')) return;
    cardFocused = false;
    close();
  };
  const page = view.dom.ownerDocument;
  view.dom.addEventListener('mousemove', move);
  view.dom.addEventListener('mouseleave', leave);
  view.dom.addEventListener('mousedown', press);
  view.dom.addEventListener('click', click);
  view.dom.addEventListener('keydown', keydown);
  view.dom.addEventListener('focusin', focusIn);
  view.dom.addEventListener('focusout', focusOut);
  page.addEventListener('pointerdown', pressOutside, true);
  return {
    update(update) {
      if (pending && (update.docChanged || update.selectionSet || !stillNames(update.state, pending))) reset();
      if (!update.startState.field(cardField, false) || update.state.field(cardField)) return;
      reset();
      if (!cardFocused) return;
      cardFocused = false;
      queueMicrotask(() => {
        if (page.activeElement === page.body) view.focus();
      });
    },
    destroy() {
      reset();
      view.dom.removeEventListener('mousemove', move);
      view.dom.removeEventListener('mouseleave', leave);
      view.dom.removeEventListener('mousedown', press);
      view.dom.removeEventListener('click', click);
      view.dom.removeEventListener('keydown', keydown);
      view.dom.removeEventListener('focusin', focusIn);
      view.dom.removeEventListener('focusout', focusOut);
      page.removeEventListener('pointerdown', pressOutside, true);
    },
  };
});

export const lineBlame = (labels: LineBlameLabels, actions: LineBlameActions): Extension => [
  blameField,
  cardField,
  EditorView.decorations.compute([blameField, 'selection'], (state): DecorationSet => {
    if (!state.field(blameField)) return Decoration.none;
    const line = state.doc.lineAt(state.selection.main.head);
    if (line.length === 0 && line.number === state.doc.lines) return Decoration.none;
    const commit = blameOfLine(state, line.number);
    const text = commit ? `${commit.author}, ${relativeTime(commit.authorTime)} • ${commit.summary}` : labels.uncommitted;
    return Decoration.set([Decoration.widget({ widget: new BlameNote(text, commit !== null), side: 1 }).range(line.to)]);
  }),
  showTooltip.compute([cardField], (state): Tooltip | null => {
    const card = state.field(cardField);
    if (!card) return null;
    return {
      pos: state.doc.line(card.line).to,
      above: false,
      create: () => ({ dom: blameCard(card, labels, actions), destroy: holdGlassRedrawGuard() }),
    };
  }),
  cardOpener(labels, actions),
  EditorView.theme({
    '.cm-line-blame': {
      marginInlineStart: '3em',
      color: 'var(--muted-foreground)',
      fontFamily: 'var(--font-sans)',
      fontStyle: 'italic',
      fontSize: '0.9em',
      cursor: 'default',
    },
    '.cm-line-blame:focus-visible, .cm-line-blame-card-message:focus-visible': {
      outline: '2px solid var(--interactive-focus-ring)',
      borderRadius: '4px',
    },
    '.cm-tooltip.cm-line-blame-card': { border: 'none', backgroundColor: 'transparent' },
    '.cm-line-blame-card-body': {
      maxWidth: '28rem',
      padding: '10px 12px',
      borderRadius: '8px',
      fontFamily: 'var(--font-sans)',
      fontSize: 'var(--text-meta)',
      lineHeight: '1.5',
      color: 'var(--muted-foreground)',
    },
    '.cm-line-blame-card-author': { color: 'var(--foreground)', fontWeight: '600' },
    '.cm-line-blame-card-sha': { fontFamily: 'var(--font-mono)' },
    '.cm-line-blame-card-message': { margin: '6px 0 8px', maxHeight: 'min(16rem, 40vh)', overflowY: 'auto', overflowWrap: 'anywhere' },
    '.cm-line-blame-card-summary': { color: 'var(--foreground)' },
    '.cm-line-blame-card-description': { whiteSpace: 'pre-wrap' },
    '.cm-line-blame-card-actions': { display: 'flex', gap: '4px' },
  }),
];
