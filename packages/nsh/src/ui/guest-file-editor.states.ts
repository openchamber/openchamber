import type { FileEditorContentKind } from "@openchamber/sdk";

export type GuestFileEditorBytes = "pending" | "small" | "large" | "failed";

export type GuestFileEditorState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  bytes: GuestFileEditorBytes | null;
  props: {
    guestId: string;
    editorId: string;
    title: string;
    contentKind: FileEditorContentKind;
    path: string;
    content: string;
    readOnly: boolean;
  };
};

const state = (
  id: string,
  contentKind: FileEditorContentKind,
  bytes: GuestFileEditorBytes | null,
  extra: { width?: number; direction?: "ltr" | "rtl"; path?: string; readOnly?: boolean } = {},
): GuestFileEditorState => ({
  id,
  width: extra.width ?? 420,
  height: 180,
  direction: extra.direction ?? "ltr",
  bytes,
  props: {
    guestId: "canvas",
    editorId: "flow",
    title: "Canvas",
    contentKind,
    path: extra.path ?? "/work/app/flow.canvas",
    content: contentKind === "text" ? '{"nodes":[],"edges":[]}' : "",
    readOnly: extra.readOnly ?? false,
  },
});

export const guestFileEditorStates: readonly GuestFileEditorState[] = [
  state("guest-file-editor-text", "text", null),
  state("guest-file-editor-read-only", "text", null, { readOnly: true, path: "C:\\work\\app\\notes.canvas" }),
  state("guest-file-editor-loading", "binary", "pending"),
  state("guest-file-editor-binary", "binary", "small", { path: "/work/app/diagram.drawio.png" }),
  state("guest-file-editor-too-large", "binary", "large"),
  state("guest-file-editor-failed", "binary", "failed"),
  state("guest-file-editor-narrow", "binary", "pending", { width: 200 }),
  state("guest-file-editor-rtl", "binary", "pending", { direction: "rtl" }),
];

export const GUEST_FILE_EDITOR_LARGE_BYTES = 20_000_001;

export const guestFileEditorBytes = (bytes: GuestFileEditorBytes | null): Promise<Uint8Array<ArrayBuffer>> => {
  if (bytes === "pending") return new Promise(() => undefined);
  if (bytes === "failed") return Promise.reject(new Error("read failed"));
  return Promise.resolve(new Uint8Array(bytes === "large" ? GUEST_FILE_EDITOR_LARGE_BYTES : 8));
};
