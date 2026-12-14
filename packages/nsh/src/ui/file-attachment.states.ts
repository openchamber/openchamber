import type { FilePart } from "./file-attachment";

export type FileAttachmentFixtureFile = {
  file: FilePart;
  name: string;
  kind: "change-request" | "guest-issue" | null;
  open: "popup" | "external" | "file" | null;
  diagramPath?: string;
};

export type FileAttachmentState =
  | { id: string; width: number; direction: "ltr" | "rtl"; kind: "files"; compact: boolean; files: FileAttachmentFixtureFile[] }
  | { id: string; width: number; direction: "ltr" | "rtl"; kind: "editor" };

const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const text: FileAttachmentFixtureFile = {
  file: { type: "file", mime: "text/plain", url: "data:text/plain;base64,SGVsbG8sIHdvcmxk", filename: "notes.txt", size: 1200 },
  name: "notes.txt",
  kind: null,
  open: "popup",
};
const pdf: FileAttachmentFixtureFile = {
  file: { type: "file", mime: "application/pdf", url: "data:application/pdf;base64,JVBERi0xLjQK", filename: "report.pdf", size: 48213 },
  name: "report.pdf",
  kind: null,
  open: "popup",
};
const diagram: FileAttachmentFixtureFile = {
  file: { type: "file", mime: "application/xml", url: "file:///work/app/flow.drawio", filename: "flow.drawio", source: { type: "file", path: "/work/app/flow.drawio" } },
  name: "flow.drawio",
  kind: null,
  open: "file",
  diagramPath: "/work/app/flow.drawio",
};
const change: FileAttachmentFixtureFile = {
  file: { type: "file", mime: "application/vnd.github.pull-request-link", url: "https://github.com/example/app/pull/12", filename: " Fix the sidebar sync " },
  name: "Fix the sidebar sync",
  kind: "change-request",
  open: "external",
};
const guest: FileAttachmentFixtureFile = {
  file: { type: "file", mime: "application/vnd.openchamber.guest-issue-link", url: "https://example.com/issues/7", filename: "Guest report" },
  name: "Guest report",
  kind: "guest-issue",
  open: "external",
};
const binary: FileAttachmentFixtureFile = {
  file: { type: "file", mime: "application/octet-stream", url: "data:application/octet-stream;base64,AAEC", filename: "archive.bin", size: 3 },
  name: "archive.bin",
  kind: null,
  open: null,
};
const image: FileAttachmentFixtureFile = {
  file: { type: "file", mime: "image/png", url: PIXEL, filename: "pixel.png", size: 68 },
  name: "pixel.png",
  kind: null,
  open: "popup",
};
const longName: FileAttachmentFixtureFile = {
  file: { type: "file", mime: "text/markdown", url: "data:text/markdown;base64,IyBIaQ==", filename: "нотатки-про-перенесення-бічної-панелі-на-нативну-оболонку.md", size: 9 },
  name: "нотатки-про-перенесення-бічної-панелі-на-нативну-оболонку.md",
  kind: null,
  open: "popup",
};
const arabic: FileAttachmentFixtureFile = {
  file: { type: "file", mime: "text/plain", url: "data:text/plain;base64,SGk=", filename: "ملاحظات.txt", size: 2 },
  name: "ملاحظات.txt",
  kind: null,
  open: "popup",
};

export const fileAttachmentStates: readonly FileAttachmentState[] = [
  { id: "files-grid", width: 640, direction: "ltr", kind: "files", compact: false, files: [text, pdf, diagram, change, guest, binary] },
  { id: "files-grid-image", width: 640, direction: "ltr", kind: "files", compact: false, files: [image] },
  { id: "files-compact", width: 640, direction: "ltr", kind: "files", compact: true, files: [text, pdf, change, binary, image] },
  { id: "files-compact-long", width: 200, direction: "ltr", kind: "files", compact: true, files: [longName] },
  { id: "files-narrow", width: 240, direction: "ltr", kind: "files", compact: false, files: [longName, text] },
  { id: "files-rtl", width: 640, direction: "rtl", kind: "files", compact: false, files: [arabic, change] },
  { id: "editor-selection", width: 640, direction: "ltr", kind: "editor" },
];

export const fileAttachmentEditor = {
  filePath: "/work/app/src/sidebar.tsx",
  fileName: "sidebar.tsx",
  relativePath: "src/sidebar.tsx",
  fileSize: 2048,
  selection: { startLine: 12, endLine: 18, text: "const rows = [];" },
};
