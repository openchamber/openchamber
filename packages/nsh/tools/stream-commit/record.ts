import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { z } from "zod";

import { commitStreamedText, hasShownStreamedText } from "../../../ui/src/components/chat/lib/streamTextCommit";

const packageDir = path.resolve(import.meta.dir, "../..");
const dirs = process.argv.slice(2);
if (dirs.length === 0) {
  dirs.push(path.join(packageDir, "tests/fixtures/transcript-small"));
  const full = path.join(homedir(), ".openchamber-nsh/fixtures/transcript");
  if (existsSync(full)) dirs.push(full);
}

const StreamLine = z.object({
  event: z.object({
    type: z.string(),
    properties: z.object({ partID: z.string().optional(), field: z.string().optional(), delta: z.string().optional() }).optional(),
  }),
});

const Session = z.object({
  messages: z.array(z.object({
    info: z.object({ role: z.string() }),
    parts: z.array(z.object({ type: z.string(), text: z.string().optional() })),
  })),
});

const streamTexts = (dir: string): string[] => {
  const texts = new Map<string, string>();
  for (const line of readFileSync(path.join(dir, "stream.jsonl"), "utf8").split("\n")) {
    if (!line.trim()) continue;
    const { event } = StreamLine.parse(JSON.parse(line));
    const props = event.properties;
    if (event.type !== "message.part.delta" || props?.partID === undefined || props.delta === undefined) continue;
    if (props.field && props.field !== "text") continue;
    texts.set(props.partID, (texts.get(props.partID) ?? "") + props.delta);
  }
  return [...texts.values()];
};

const sessionTexts = (dir: string): string[] =>
  Session.parse(JSON.parse(readFileSync(path.join(dir, "session.json"), "utf8")))
    .messages.filter((message) => message.info.role === "assistant")
    .flatMap((message) => message.parts.flatMap((part) => (part.type === "text" && part.text ? [part.text] : [])));

const moduleInputs = [
  "An unfinished thought abo",
  "First line of a paragraph.\nSecond li",
  "First paragraph.\n\nSecond par",
  "- one\n- tw",
  "- one\n- two\n",
  "1. one\n  more of one\n2. tw",
  '```py\nprint("a")\nprint("b")\n',
  '```py\nprint("a")\n```\nAfter',
  "```py\na = 1\n\nb = 2\n",
  "Intro.\n\n## Plan\n\nStep one is",
  "Intro.\n\n## Plan\n\nStep one.\n\n",
  "Intro.\n\n**Summary**\n\nAll go",
  "**Note:** read this.\n\nMor",
  "Some text.\n## Next\n\nBody\n\n",
  "Some text.\n## Nex",
  "```ts\n" + "const value = 1234567890;\n".repeat(80) + "const unfinis",
  "A finished sentence lives here, and it keeps going on. ".repeat(30) + "and an unfinished trail",
  "word ".repeat(320) + "unfinishe",
  "x".repeat(1600),
  "",
];

const edges = [
  "Para one. \n\nPara two",
  "﻿\n\nText",
  "​‍\n\n",
  "Line one.\r\n\r\nLine two",
  "**Title**\r\n\r\nBody text",
  "__Title__:\n\nBody",
  "**Title** :\n\nBody",
  "**a**\n\nb",
  "**\n\nb",
  "    ```\ncode\n",
  "   ~~~~\ncode\n~~~\n~~~~\nafter\n",
  "####### seven\n\nnext",
  "###### six\n\nnext",
  "#no space\n\nnext",
  "1) one\n2) tw",
  "12. twelve\n13. th",
  "+ plus\n+ pl",
  "\t- tab\n- x",
  "Sentence ends.” Next one!» more? (yes)… done. tail " + "z".repeat(330),
  "😀".repeat(800) + "\n\nend",
  "😀 ".repeat(400) + "tail",
  "Ends.　" + "y ".repeat(200),
  "no sentence " + "w".repeat(400),
  "x".repeat(330),
  "a".repeat(1499),
  "a".repeat(1500),
  "a".repeat(1501),
];

const texts: string[] = [];
const cases: [number, number, number, boolean][] = [];
const record = (text: string, prefixes: Iterable<number>) => {
  const id = texts.length;
  texts.push(text);
  for (const end of prefixes) {
    if (end > 0 && end < text.length && /[\udc00-\udfff]/.test(text[end])) continue;
    const prefix = text.slice(0, end);
    cases.push([id, end, commitStreamedText(prefix).length, hasShownStreamedText(prefix)]);
  }
};
const every = (text: string, step: number) => {
  const ends = new Set<number>([text.length]);
  for (let end = 0; end <= text.length; end += step) ends.add(end);
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) {
    ends.add(at);
    ends.add(at + 1);
  }
  return [...ends].sort((a, b) => a - b);
};

for (const text of [...moduleInputs, ...edges]) record(text, every(text, 1));
for (const dir of dirs) {
  for (const text of streamTexts(dir)) record(text, every(text, 1));
  const seen = new Set<string>();
  for (const text of sessionTexts(dir)) {
    if (seen.has(text) || seen.size >= 24) continue;
    seen.add(text);
    record(text, every(text, 17));
  }
}

const out = path.join(packageDir, "ext/openchamber-native/src/transcript/stream_commit.cases.json");
writeFileSync(out, `${JSON.stringify({ texts, cases })}\n`);
console.log(`${cases.length} cases over ${texts.length} texts -> ${path.relative(packageDir, out)}`);
