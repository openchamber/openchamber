export type MarkdownRendererImplState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  render: "content" | "renderer" | "simple";
  variant?: "assistant" | "tool" | "reasoning";
  isStreaming?: boolean;
  allowRawHtml?: boolean;
  frontmatter?: "hide" | "properties";
  content: string;
};

const PROSE = "The cache is read **before** the lock is taken, so two writers can see the same `version` and both commit. See [the locking notes](https://example.com/locking) for the order the store expects.\n\nThe fix takes the lock first and reads inside it.";

const HEADINGS = "# Migration plan\n\nThree steps, in order.\n\n## Read the old config\n\nThe reader stays as it is.\n\n### Write the new one\n\nOnly after the read succeeds.";

const LISTS = "Before the release:\n\n- Update the lockfile\n- Run the gate\n  - type check\n  - lint\n- Tag the commit\n\n1. Build\n2. Sign\n3. Upload\n\n- [x] Changelog written\n- [ ] Notes reviewed";

const QUOTES = "> The store must never be read outside the lock.\n\n> [!WARNING]\n> Deleting the cache also drops the drafts that were not sent.";

const CODE = "Run this once:\n\n```bash\nbun install --frozen-lockfile\nbun run check:changed -- --fast\n```\n\nThen restart the server.";

const TABLE = "| Step | Time | Result |\n| --- | ---: | --- |\n| Install | 4.1 s | ok |\n| Gate | 9.3 s | ok |\n| Build | 41 s | failed |";

const LONG = "Це довга відповідь українською, щоб перевірити перенесення рядків у вузькій колонці: кеш читається до того, як береться блокування, тому два записувачі бачать ту саму версію й обидва зберігають зміни, а друга зміна мовчки затирає першу.";

const ARABIC = "يقرأ هذا الفرع الإعدادات القديمة **قبل** تشغيل الترحيل، ثم يكتب الإعدادات الجديدة.\n\n- الخطوة الأولى\n- الخطوة الثانية";

const ALERTS = "> [!NOTE]\n> Drafts are kept for seven days.\n\n> [!TIP]\n> Press Return to send.\n\n> [!IMPORTANT]\n> The token is shown once.\n\n> [!WARNING]\n> The cache is cleared on update.\n\n> [!CAUTION]\n> This deletes the branch.";

const HTML = "<details>\n<summary>Build log</summary>\n\nThe build took <kbd>41 s</kbd> and failed on the last step.\n\n</details>\n\nPress <kbd>Esc</kbd> to stop.";

const MATH = "The cost grows as $n \\log n$ for every merge.\n\n$$\nT(n) = 2T(n/2) + n\n$$";

const NESTED_MATH = "- Cost $x^2$ per row\n\n  $$\n  \\sum_{i=1}^{n} a_i\n  $$\n\n  After it.\n\n> Quoted\n>\n> $$\n> \\frac{a}{b}\n> $$\n>\n> After it.\n\n| Case | Cost |\n| --- | --- |\n| Best | $n \\log n$ |\n| Worst | $\\sqrt{n^3}$ |\n\nBroken $\\frac{a}{$ ends.";

const LINE_MATH = "$$x^2$$\n\nWords before $$\\frac{a}{b}$$ and words after it.\n\nBold **one $$y$$ two** and \\(z\\) with $w$ in the line.\n\n\\(\\frac{a}{b} +\nc\\) starts a paragraph.\n\n- Item $$x$$ tail\n- $$y$$\n\n> Quoted $$x$$\n\n$$x$$ $$y$$\n\n## Heading $$x$$\n\n| Case | Cost |\n| --- | --- |\n| Best | $$\\frac{a}{b}$$ |\n\nEnds with $$z$$";

const FRONTMATTER_BODY = "# Release checklist\n\nRun the gate, then tag the commit.";

const FRONTMATTER = `---\ntitle: Release checklist\nstatus: draft\ntags:\n  - release\n  - desktop\n---\n${FRONTMATTER_BODY}`;

export const markdownRendererImplStates: readonly MarkdownRendererImplState[] = [
  { id: "markdown-prose", width: 560, direction: "ltr", render: "content", content: PROSE },
  { id: "markdown-headings", width: 560, direction: "ltr", render: "content", content: HEADINGS },
  { id: "markdown-lists", width: 560, direction: "ltr", render: "content", content: LISTS },
  { id: "markdown-quotes", width: 560, direction: "ltr", render: "content", content: QUOTES },
  { id: "markdown-code", width: 560, direction: "ltr", render: "content", content: CODE },
  { id: "markdown-table", width: 560, direction: "ltr", render: "content", content: TABLE },
  { id: "markdown-tool", width: 560, direction: "ltr", render: "content", variant: "tool", content: PROSE },
  { id: "markdown-reasoning", width: 560, direction: "ltr", render: "content", variant: "reasoning", content: PROSE },
  { id: "markdown-streaming", width: 560, direction: "ltr", render: "content", isStreaming: true, content: "The lock is taken **first and the read" },
  { id: "markdown-invisible", width: 560, direction: "ltr", render: "content", content: "​​" },
  { id: "markdown-renderer", width: 560, direction: "ltr", render: "renderer", content: PROSE },
  { id: "markdown-simple", width: 560, direction: "ltr", render: "simple", content: HEADINGS },
  { id: "markdown-alerts", width: 560, direction: "ltr", render: "content", content: ALERTS },
  { id: "markdown-html", width: 560, direction: "ltr", render: "content", allowRawHtml: true, content: HTML },
  { id: "markdown-math", width: 560, direction: "ltr", render: "content", content: MATH },
  { id: "markdown-empty", width: 560, direction: "ltr", render: "content", content: "" },
  { id: "markdown-renderer-tool", width: 560, direction: "ltr", render: "renderer", variant: "tool", content: PROSE },
  { id: "markdown-renderer-reasoning", width: 560, direction: "ltr", render: "renderer", variant: "reasoning", content: PROSE },
  { id: "markdown-renderer-streaming", width: 560, direction: "ltr", render: "renderer", isStreaming: true, content: "The lock is taken **first and the read" },
  { id: "markdown-simple-frontmatter-hide", width: 560, direction: "ltr", render: "simple", frontmatter: "hide", content: FRONTMATTER },
  { id: "markdown-simple-frontmatter-properties", width: 560, direction: "ltr", render: "simple", frontmatter: "properties", content: FRONTMATTER },
  { id: "markdown-simple-html", width: 560, direction: "ltr", render: "simple", allowRawHtml: true, content: HTML },
  { id: "markdown-narrow", width: 200, direction: "ltr", render: "content", content: LONG },
  { id: "markdown-rtl", width: 560, direction: "rtl", render: "content", content: ARABIC },
  { id: "markdown-math-nested", width: 560, direction: "ltr", render: "content", content: NESTED_MATH },
  { id: "markdown-math-lines", width: 560, direction: "ltr", render: "content", content: LINE_MATH },
];
