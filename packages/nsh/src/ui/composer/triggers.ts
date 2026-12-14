export type TriggerKind = "command" | "skill" | "snippet" | "mention" | "emoji";

export type Trigger = {
  kind: TriggerKind;
  query: string;
  start: number;
  end: number;
};

const MAX_TOKEN = 256;

const SIGILS = {
  skill: ["$", "¥", "￥", "＄"],
  snippet: ["#"],
};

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

function inlineTrigger(value: string, cursor: number, sigils: readonly string[], kind: TriggerKind): Trigger | null {
  const floor = Math.max(0, cursor - MAX_TOKEN);
  for (let index = cursor - 1; index >= floor; index -= 1) {
    const code = value.charCodeAt(index);
    if (isSpace(code)) return null;
    if (!sigils.includes(value[index])) continue;
    if (index > 0 && !isSpace(value.charCodeAt(index - 1))) return null;
    return { kind, query: value.slice(index + 1, cursor), start: index, end: cursor };
  }
  return null;
}

const EMOJI_NAME = /^[a-z0-9_+-]{2,}$/i;

function emojiTrigger(value: string, cursor: number): Trigger | null {
  const found = inlineTrigger(value, cursor, [":"], "emoji");
  if (!found || !EMOJI_NAME.test(found.query)) return null;
  return { ...found, query: found.query.toLowerCase() };
}

/** `snippetsEnabled` is React's snippet picker setting: off, "#" opens nothing and stays plain text. */
export function resolveTrigger(value: string, cursor: number, snippetsEnabled = true): Trigger | null {
  if (cursor < 0 || cursor > value.length) return null;
  return (
    commandTrigger(value, cursor) ??
    inlineTrigger(value, cursor, SIGILS.skill, "skill") ??
    (snippetsEnabled ? inlineTrigger(value, cursor, SIGILS.snippet, "snippet") : null) ??
    inlineTrigger(value, cursor, ["@"], "mention") ??
    emojiTrigger(value, cursor)
  );
}
