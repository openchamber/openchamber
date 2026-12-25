import { connectHost, createFileSaveTracker } from '@openchamber/sdk';
import { applyHostReady, mountButton, mountEmpty } from '@openchamber/sdk/ui';

import { checklistVersion, insertItem, parseChecklist, serializeChecklist, type ChecklistLine } from './checklist.ts';

const host = connectHost();
const root = document.querySelector<HTMLElement>('#root');
if (!root) throw new Error('Missing root');

const style = document.createElement('style');
style.textContent = `
  html, body { margin: 0; height: 100%; background: var(--oc-bg); color: var(--oc-fg); font-family: var(--oc-font); }
  body { font-size: calc(13rem / 14); }
  #root { box-sizing: border-box; height: 100%; overflow: auto; padding: 16px 20px; }
  .note { margin: 2px 0; color: var(--oc-muted); white-space: pre-wrap; min-height: 1em; }
  .item { display: flex; align-items: center; gap: 8px; margin: 2px 0; }
  .item input[type="checkbox"] { width: 14px; height: 14px; margin: 0; accent-color: var(--oc-fg); }
  .item input[type="checkbox"]:focus-visible { outline: 1.5px solid color-mix(in srgb, var(--oc-fg) 60%, transparent); outline-offset: 1.5px; }
  .item input[type="text"] { flex: 1; min-width: 0; border: 0; border-radius: calc(var(--oc-radius) - 2px); padding: 5px 7px;
    background: transparent; color: inherit; font: inherit; caret-color: var(--oc-primary); }
  .item input[type="text"]:hover { box-shadow: inset 0 0 0 0.5px color-mix(in srgb, var(--oc-fg) 16%, transparent); }
  .item input[type="text"]:focus { outline: none; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--oc-fg) 45%, transparent); }
  .item.done input[type="text"] { color: var(--oc-muted); text-decoration: line-through; }
  .item .remove { visibility: hidden; }
  .item:hover .remove, .item:focus-within .remove { visibility: visible; }
  .actions { margin-top: 12px; }
  @media (hover: none) { .item .remove { visibility: visible; } }
  @media (forced-colors: active) { .item input[type="text"]:focus { outline: 2px solid Highlight; } }
`;
document.head.append(style);

host.onReady((context) => applyHostReady(context, document.documentElement));

let lines: ChecklistLine[] = [];
let readOnly = false;
let tracker = createFileSaveTracker(null);

const content = (): string => serializeChecklist(lines);

const reportChange = (): void => {
  host.reportFileChange(tracker.observe(checklistVersion(content())));
};

const render = (): void => {
  root.replaceChildren();
  if (!lines.some((line) => line.kind === 'item') && readOnly) {
    mountEmpty(root, { title: 'No items', body: 'This checklist is empty.' });
    return;
  }
  lines.forEach((line, index) => {
    if (line.kind === 'text') {
      const note = document.createElement('p');
      note.className = 'note';
      note.textContent = line.text;
      root.append(note);
      return;
    }
    const row = document.createElement('div');
    row.className = line.done ? 'item done' : 'item';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = line.done;
    check.disabled = readOnly;
    check.addEventListener('change', () => {
      line.done = check.checked;
      row.className = line.done ? 'item done' : 'item';
      reportChange();
    });
    const text = document.createElement('input');
    text.type = 'text';
    text.value = line.text;
    text.readOnly = readOnly;
    text.setAttribute('aria-label', 'Item');
    text.addEventListener('input', () => {
      line.text = text.value;
      reportChange();
    });
    row.append(check, text);
    if (!readOnly) {
      const remove = document.createElement('span');
      remove.className = 'remove';
      mountButton(remove, {
        label: 'Remove', variant: 'ghost', size: 'xs',
        onClick: () => {
          lines = lines.filter((_, lineIndex) => lineIndex !== index);
          reportChange();
          render();
        },
      });
      row.append(remove);
    }
    root.append(row);
  });
  if (readOnly) return;
  const actions = document.createElement('div');
  actions.className = 'actions';
  mountButton(actions, {
    label: 'Add item', variant: 'secondary', size: 'sm',
    onClick: () => {
      lines = insertItem(lines, '');
      reportChange();
      render();
      const inputs = root.querySelectorAll<HTMLInputElement>('.item input[type="text"]');
      inputs.item(inputs.length - 1)?.focus();
    },
  });
  root.append(actions);
};

host.onFileOpen((file) => {
  if (file.encoding !== 'text') {
    host.reportFileUnsupported();
    return;
  }
  lines = parseChecklist(file.content);
  readOnly = file.readOnly;
  tracker = createFileSaveTracker(checklistVersion(content()));
  render();
});

host.onFileSnapshot(() => {
  const text = content();
  return { content: text, version: checklistVersion(text) };
});

host.onFileSaved((version) => {
  host.reportFileChange({ dirty: tracker.markSaved(version), edited: false });
});
