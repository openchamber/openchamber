export type ChatExternalLinkState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { href: string; text: string; class: string; title?: string; ariaLabel?: string; row?: boolean };
};

const LINK = "truncate text-status-info underline underline-offset-2 hover:opacity-80";
const REACT_LINK = "truncate text-[var(--status-info)] underline underline-offset-2 hover:opacity-80";

export const CHAT_EXTERNAL_LINK_CLASSES = { nsh: LINK, react: REACT_LINK };

export const chatExternalLinkStates: readonly ChatExternalLinkState[] = [
  { id: "chat-external-link", width: 320, direction: "ltr", props: { href: "https://example.com/docs", text: "https://example.com/docs", class: "link", title: "https://example.com/docs" } },
  { id: "chat-external-link-named", width: 320, direction: "ltr", props: { href: "https://example.com/a", text: "Release notes", class: "link", ariaLabel: "Open the release notes" } },
  { id: "chat-external-link-row", width: 320, direction: "ltr", props: { href: "https://example.com/search?q=nsh", text: "Search result title", class: "row", row: true } },
  { id: "chat-external-link-unsafe", width: 320, direction: "ltr", props: { href: "javascript:alert(1)", text: "javascript:alert(1)", class: "link" } },
  {
    id: "chat-external-link-long",
    width: 160,
    direction: "ltr",
    props: { href: "https://example.com/a/very/long/path/that/does/not/fit/in/the/frame", text: "https://example.com/a/very/long/path/that/does/not/fit/in/the/frame", class: "link" },
  },
  { id: "chat-external-link-rtl", width: 320, direction: "rtl", props: { href: "https://example.com/ar", text: "ملاحظات الإصدار", class: "link" } },
];

export const CHAT_EXTERNAL_LINK_ROW = {
  nsh: "group flex-row min-w-0 gap-2 rounded-lg px-2 py-1.5 hover:bg-interactive-hover/30",
  react: "group flex min-w-0 gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-interactive-hover/30",
};
