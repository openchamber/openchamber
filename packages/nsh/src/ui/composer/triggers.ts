export type TriggerKind = "command" | "mention";

export type Trigger = {
  kind: TriggerKind;
  query: string;
  start: number;
  end: number;
};

const MAX_TOKEN = 256;

const isSpace = (code: number) => code === 32 || code === 10 || code === 9 || code === 13 || code === 0xa0;

function commandTrigger(value: string, cursor: number): Trigger | null {
  if (value.charCodeAt(0) !== 47) return null;
  let end = 1;
  while (end < value.length && end <= MAX_TOKEN) {
    const code = value.charCodeAt(end);
    if (code === 32) return null;
    if (code === 10) break;
    end += 1;
  }
  if (end > MAX_TOKEN || cursor > end) return null;
  return { kind: "command", query: value.slice(1, end), start: 0, end };
}

function mentionTrigger(value: string, cursor: number): Trigger | null {
  const floor = Math.max(0, cursor - MAX_TOKEN);
  for (let index = cursor - 1; index >= floor; index -= 1) {
    const code = value.charCodeAt(index);
    if (isSpace(code)) return null;
    if (code !== 64) continue;
    if (index > 0 && !isSpace(value.charCodeAt(index - 1))) return null;
    return { kind: "mention", query: value.slice(index + 1, cursor), start: index, end: cursor };
  }
  return null;
}

export function resolveTrigger(value: string, cursor: number): Trigger | null {
  if (cursor < 0 || cursor > value.length) return null;
  return commandTrigger(value, cursor) ?? mentionTrigger(value, cursor);
}
