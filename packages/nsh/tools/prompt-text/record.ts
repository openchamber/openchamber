import { writeFileSync } from "node:fs";
import path from "node:path";

import { prepareUserMarkdownContent } from "../../../ui/src/components/chat/message/parts/userTextPartContent";

type Names = { agent?: string; skills?: string[]; files?: string[] };

const skills = ["review", "docs:pdf", "deploy", "a-b", "x"];
const files = ["OpenChamber_2026@2x.png", "shot (1).png", "нотатки.md", "a*b's!.txt"];

const inputs: [string, Names?][] = [
  ["one\ntwo\nthree"], ["one  \ntwo   \n\n\nthree\n"], ["\n lead\n"], ["one\r\ntwo"], [""],
  ["+"], ["-"], ["*"], ["  +  "], ["\n-\n"], ["- item\n- other\nstill other"], ["looks good\n+"], ["++"],
  ["first\nsecond\n```ts\nconst x = 1\nconst y = 2\n```\nthird"], ["a\n~~~\nb\nc\n~~~\nd\n```\nopen\nfence"],
  ["> quote\nmore\n\n1. a\n2. b"], ["a `code\nspan` b\nc"],
  ["C:\\.ssh and why\\? and a\\*b"], ["\\\\.x \\.y `\\.z`"], ["see [a\\.b](https://e.com/a\\.b) and https://e.com/\\.c"],
  ["```\na\\.b\n```\nc\\.d"], ["![a\\.b](c.png) d\\."],
  ["```\n/\\[a\\]\\.b/\n```\nc\\.d \\(x\\.y\\) `\\[z\\.`"], ["`a\\.b`\r\nc\\.d\r\n```\r\ne\\?\r\n```"], ["\\[a\\.b\\] and \\.c"], ["see \\[a\\.b\\] now \\.c"], ["\\[\na\\.b\n\\]\n\\.c"], ["\\(a\\.b and \\.c"], ["\\\\(a\\.b\\)"], ["\\(a\n\\.b\\) \\(a\n\n\\.b\\)"], ["\\[1\\]\\[a\\.3\\]"],
  ["$review then /review, not $5 or $other", { skills }], ["¥review ￥review ＄review", { skills }], ["use $docs:pdf.", { skills }],
  ["ship $deploy:prod", { skills }], ["$review\n/deploy\n$a-b- $x_y $x", { skills }], ["path/review a$review ($review) $Review", { skills }],
  ["$review, $review. $review)", { skills }], ["`$review` and ` $review `", { skills }], ["$review", {}], ["/review:", { skills }],
  ["$docs:pdf.more now", { skills }], ["$deploy:prod.eu, go", { skills }], ["ні\u00a0$review\u3000/deploy", { skills }],
  ["Look at [OpenChamber_2026@2x.png] and [notes], see [docs](https://example.com)", { files }],
  ["[shot (1).png], [ SHOT (1).PNG ] [НОТАТКИ.md].\n[a*b's!.txt]!", { files }], ["```\n[нотатки.md]\n```\n[нотатки.md]", { files }],
  ["[нотатки.md](x) [нотатки.md", { files }], ["[[нотатки.md]]", { files }], ["[нотатки.md]", {}],
  ["@build hello\n@build again", { agent: "build" }], ["hello build", { agent: "build" }], ["@my agent, go", { agent: "my agent" }],
  ["mail me@build.dev", { agent: "build" }], ["@build $review [нотатки.md]\nrun /deploy, please", { agent: "build", skills, files }],
];

const cases = inputs.map(([text, names = {}]) => ({
  text,
  ...names,
  prepared: prepareUserMarkdownContent({
    textContent: text,
    agentMention: names.agent ? { name: names.agent, token: `@${names.agent}` } : undefined,
    skillNames: new Set(names.skills),
    attachments: names.files?.map((filename) => ({ filename, iconId: "file" })),
  }),
}));

writeFileSync(
  path.resolve(import.meta.dir, "../../ext/openchamber-native/src/transcript/prompt_text.cases.json"),
  `[\n${cases.map((entry) => JSON.stringify(entry)).join(",\n")}\n]\n`,
);
console.log(`${cases.length} cases`);
