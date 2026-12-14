import type { MarkdownNode } from "./markdown-media";

type Props = {
  mode?: "assistant" | "document" | "local";
  settled?: boolean;
  linked?: boolean;
  src?: string;
  alt?: string;
  title?: string;
  "data-oc-media-source"?: string;
};

type StateVariant =
  | { kind: "image"; result?: "ready" | "pending" | "failed"; gallery?: boolean }
  | { kind: "video"; result?: "ready" | "pending" | "failed" }
  | { kind: "picture"; result: "ready" | "pending"; scheme: "light" | "dark"; altOnly?: boolean }
  | { kind: "paragraph"; result?: "ready" | "pending"; content: "prose" | "images" | "video"; gallery?: boolean };
type State = { id: string; width: number; direction: "ltr" | "rtl"; props: Props } & StateVariant;

function state(name: string, value: { props: Props } & StateVariant,
  width = 300, direction: State["direction"] = "ltr"): State {
  return { id: `markdown-media-${name}`, width, direction, ...value };
}

export const PHOTO = "diagram.png";
export const WIDE = "overview.png";
export const SELECTED = "theme.png";
export const REMOTE = "https://example.test/architecture.png";
export const LOCAL_CLIP = "demo.mp4";
export const REMOTE_CLIP = "https://example.test/clip.mp4";
export const BARE_CLIP = "https://github.com/user-attachments/assets/123-abcd";
export const SIGNED = "https://example.test/diagram.png?oc_url_token=fixture";
export const INCOMPLETE = "streamdown:incomplete-image";
export const PROSE = "Rendered as a paragraph.";
export const PNG = `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEgAAAAwCAIAAAA9/qu8AAAAU0lEQVR4nO3PAQkAIBDAwC9nEKuY3BgyOViA3ax9vmyeH4CBgSUDqwVWC6wWWC2wWmC1wGqB1QKrBVYLrBZYLbBaYLXAaoHVAqsFVgusFlgtsFoXLWOc4gA6MKQAAAAASUVORK5CYII=`;
export const THEME_PNG = `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEgAAAAwCAIAAAA9/qu8AAAAU0lEQVR4nO3PQQ0AIBDAsFPIFztIRwYZaTIB65y1v2yeH4CBgSUDqwVWC6wWWC2wWmC1wGqB1QKrBVYLrBZYLbBaYLXAaoHVAqsFVgusFlgtsFoXcmZ0Yi1UjSYAAAAASUVORK5CYII=`;

export const IMAGE_ROW: MarkdownNode = {
  type: "element", tagName: "p", properties: {},
  children: [PHOTO, WIDE].map((src) => ({ type: "element", tagName: "img", properties: { src }, children: [] })),
};
export const VIDEO_PARAGRAPH: MarkdownNode = {
  type: "element", tagName: "p", properties: {},
  children: [{ type: "element", tagName: "a", properties: { href: BARE_CLIP }, children: [{ type: "text", value: BARE_CLIP }] }],
};

export const markdownMediaStates = [
  state("external", { kind: "image", props: { mode: "assistant", src: REMOTE, title: "Architecture" } }),
  state("linked", { kind: "image", props: { mode: "assistant", linked: true, src: REMOTE } }),
  state("signed", { kind: "image", props: { mode: "assistant", src: SIGNED } }),
  state("empty", { kind: "image", props: { mode: "assistant" } }),
  state("incomplete", { kind: "image", props: { mode: "assistant", src: INCOMPLETE } }),
  state("no-owner", { kind: "image", props: { src: PHOTO } }),
  state("unsettled", { kind: "image", result: "ready", props: { mode: "assistant", settled: false, src: PHOTO } }),
  state("loading", { kind: "image", result: "pending", props: { mode: "assistant", src: PHOTO } }),
  state("failed", { kind: "image", result: "failed", props: { mode: "assistant", src: PHOTO } }),
  state("ready", { kind: "image", result: "ready", props: { mode: "assistant", "data-oc-media-source": PHOTO, alt: "Architecture diagram" } }),
  state("gallery", { kind: "image", result: "ready", gallery: true, props: { mode: "assistant", src: PHOTO } }),
  state("local", { kind: "image", result: "ready", props: { mode: "local", src: PHOTO } }),
  state("document-ready", { kind: "image", result: "ready", props: { mode: "document", src: PHOTO } }),
  state("document-failed", { kind: "image", result: "failed", props: { mode: "document", src: PHOTO } }),
  state("document-waiting", { kind: "image", result: "pending", props: { mode: "document", src: PHOTO } }),
  state("document-empty", { kind: "image", props: { mode: "document", alt: "Architecture" } }),
  state("picture-selected", { kind: "picture", result: "ready", scheme: "dark", props: { mode: "document" } }),
  state("picture-alt", { kind: "picture", result: "ready", scheme: "dark", altOnly: true, props: { mode: "document", alt: "Architecture" } }),
  state("picture-fallback", { kind: "picture", result: "ready", scheme: "light", props: { mode: "document" } }),
  state("picture-pending", { kind: "picture", result: "pending", scheme: "dark", props: { mode: "document" } }),
  state("picture-chat", { kind: "picture", result: "ready", scheme: "dark", props: { mode: "assistant", settled: false } }),
  state("video-empty", { kind: "video", props: {} }),
  state("video-linked", { kind: "video", props: { mode: "assistant", linked: true, src: LOCAL_CLIP } }),
  state("video-remote", { kind: "image", props: { mode: "assistant", src: REMOTE_CLIP, alt: "Demo" } }),
  state("video-pending", { kind: "video", result: "pending", props: { mode: "assistant", src: LOCAL_CLIP } }),
  state("video-ready", { kind: "video", result: "ready", props: { mode: "assistant", src: LOCAL_CLIP } }),
  state("video-failed", { kind: "video", result: "failed", props: { mode: "assistant", src: LOCAL_CLIP } }),
  state("paragraph", { kind: "paragraph", content: "prose", props: {} }),
  state("row-waiting", { kind: "paragraph", content: "images", result: "pending", props: { mode: "assistant", settled: false } }),
  state("row-ready", { kind: "paragraph", content: "images", result: "ready", props: { mode: "assistant" } }),
  state("gallery-pair", { kind: "paragraph", content: "images", result: "ready", gallery: true, props: { mode: "assistant" } }),
  state("bare-chat", { kind: "paragraph", content: "video", props: { mode: "assistant" } }),
  state("bare-document", { kind: "paragraph", content: "video", result: "ready", props: { mode: "document" } }),
  state("narrow", { kind: "image", props: { src: "https://example.test/architecture%20deployment%20and%20network%20overview.png" } }, 158),
  state("rtl", { kind: "image", result: "failed", props: { mode: "assistant", src: "مخطط البنية التحتية وتفاصيل الشبكة.png" } }, 300, "rtl"),
];

export type MarkdownMediaState = State;
export const MEDIA_FRAME = { width: 952, column: 300, gap: 12, padding: 14 };
