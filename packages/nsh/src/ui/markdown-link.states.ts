export type MarkdownLinkState = {
  id: string;
  kind: "link" | "code";
  href?: string;
  text: string;
  markdown: string;
  behaviorOnly?: boolean;
};

export const markdownLinkStates: readonly MarkdownLinkState[] = [
  { id: "md-link-named", kind: "link", href: "https://example.com/docs/locking", text: "the locking notes", markdown: "[the locking notes](https://example.com/docs/locking)" },
  { id: "md-link-bare", kind: "link", href: "https://example.com/changelog", text: "https://example.com/changelog", markdown: "<https://example.com/changelog>" },
  { id: "md-code-short", kind: "code", text: "readLocked", markdown: "`readLocked`" },
  { id: "md-code-long", kind: "code", text: "bun run check:changed -- --fast --include packages/nsh/src/ui", markdown: "`bun run check:changed -- --fast --include packages/nsh/src/ui`" },
  { id: "md-code-file", kind: "code", text: "src/lib/cache.ts", markdown: "`src/lib/cache.ts`", behaviorOnly: true },
  { id: "md-link-preview", kind: "link", href: "http://localhost:5173/", text: "the dev server", markdown: "[the dev server](http://localhost:5173/)", behaviorOnly: true },
  { id: "md-link-guest", kind: "link", text: "ENG-1842", markdown: "ENG-1842", behaviorOnly: true },
];
