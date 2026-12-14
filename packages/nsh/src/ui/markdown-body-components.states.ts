import type { HastElement, MarkdownPresentationPurpose } from "./markdown-body-components";

const VIDEO_URL = "https://cdn.example.com/media/release-walkthrough.mp4";

const text = (value: string) => ({ type: "text" as const, value });

export const bareVideoParagraph: HastElement = {
  type: "element",
  tagName: "p",
  properties: {},
  children: [{ type: "element", tagName: "a", properties: { href: VIDEO_URL }, children: [text(VIDEO_URL)] }],
};

export const codeParagraph: HastElement = {
  type: "element",
  tagName: "p",
  properties: {},
  children: [{ type: "element", tagName: "code", properties: {}, children: [text("bun run dev")] }],
};

export const linkParagraph: HastElement = {
  type: "element",
  tagName: "p",
  properties: {},
  children: [{ type: "element", tagName: "a", properties: { href: "https://example.com/docs/setup" }, children: [text("https://example.com/docs/setup")] }],
};

export const plainParagraph: HastElement = { type: "element", tagName: "p", properties: {}, children: [text("A paragraph copied as plain text.")] };

export type MarkdownBodyComponentsState =
  | { id: string; kind: "image"; purpose?: MarkdownPresentationPurpose; src: string; alt?: string; mediaSource?: string; direction?: "rtl" }
  | { id: string; kind: "video"; purpose?: MarkdownPresentationPurpose; src: string; title?: string; mediaSource?: string }
  | { id: string; kind: "source"; purpose?: MarkdownPresentationPurpose; src: string }
  | { id: string; kind: "paragraph"; purpose?: MarkdownPresentationPurpose; node: HastElement; text: string }
  | { id: string; kind: "strong"; text: string }
  | { id: string; kind: "list-item"; text: string; direction?: "rtl" }
  | { id: string; kind: "summary"; open: boolean; text: string; direction?: "rtl" };

export const markdownBodyComponentsStates: readonly MarkdownBodyComponentsState[] = [
  { id: "markdown-body-components-image-alt", kind: "image", purpose: "copy", src: "https://example.com/assets/diagram.png", alt: "Architecture diagram" },
  { id: "markdown-body-components-image-file", kind: "image", purpose: "image", src: "https://example.com/assets/diagram-final-version.png" },
  { id: "markdown-body-components-video", kind: "video", purpose: "copy", src: "/videos/demo-recording.mp4" },
  { id: "markdown-body-components-video-title", kind: "video", purpose: "copy", src: "/videos/demo-recording.mp4", title: "Demo recording" },
  { id: "markdown-body-components-source", kind: "source", purpose: "copy", src: "/videos/demo-recording.webm" },
  { id: "markdown-body-components-paragraph-video", kind: "paragraph", purpose: "copy", node: bareVideoParagraph, text: VIDEO_URL },
  { id: "markdown-body-components-paragraph-copy", kind: "paragraph", purpose: "copy", node: plainParagraph, text: "A paragraph copied as plain text." },
  { id: "markdown-body-components-paragraph-code", kind: "paragraph", node: codeParagraph, text: "bun run dev" },
  { id: "markdown-body-components-strong", kind: "strong", text: "Bold words" },
  { id: "markdown-body-components-list-item", kind: "list-item", text: "A list item with enough words to wrap onto a second line in a narrow column" },
  { id: "markdown-body-components-summary", kind: "summary", open: false, text: "Show the details" },
  { id: "markdown-body-components-summary-open", kind: "summary", open: true, text: "Hide the details" },
  { id: "markdown-body-components-summary-rtl", kind: "summary", open: true, text: "إظهار التفاصيل", direction: "rtl" },
  { id: "markdown-body-components-image-rtl", kind: "image", purpose: "copy", src: "https://example.com/assets/مخطط.png", direction: "rtl" },
  { id: "markdown-body-components-image-media-source", kind: "image", purpose: "copy", src: "blob:https://example.com/5f1c", mediaSource: "/workspace/screenshots/settings-panel.png" },
  { id: "markdown-body-components-video-media-source", kind: "video", purpose: "image", src: "blob:https://example.com/9a2e", mediaSource: "/workspace/recordings/onboarding.webm" },
  { id: "markdown-body-components-paragraph-link-copy", kind: "paragraph", purpose: "copy", node: linkParagraph, text: "https://example.com/docs/setup" },
  { id: "markdown-body-components-image-inline", kind: "image", src: "https://example.com/assets/diagram.png", alt: "Architecture diagram" },
  { id: "markdown-body-components-video-inline", kind: "video", src: "/videos/demo-recording.mp4" },
  { id: "markdown-body-components-source-inline", kind: "source", src: "/videos/demo-recording.webm" },
  { id: "markdown-body-components-paragraph-plain", kind: "paragraph", node: plainParagraph, text: "A paragraph shown in the chat." },
  { id: "markdown-body-components-list-item-rtl", kind: "list-item", text: "عنصر قائمة بنص طويل بما يكفي لالتفافه إلى سطر ثانٍ في عمود ضيق", direction: "rtl" },
];
