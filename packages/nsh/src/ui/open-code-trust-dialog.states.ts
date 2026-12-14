import type { OpenCodeTrustDialogProps } from "./open-code-trust-dialog";

type Request = NonNullable<OpenCodeTrustDialogProps["request"]>;
type Locale = "en" | "de" | "ar";
type Outcome = "saved" | "pending" | "failed" | "changed";

export type OpenCodeTrustDialogState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale: Locale;
  props: Pick<OpenCodeTrustDialogProps, "request">;
  outcome?: Outcome;
};

const directory = "/projects/atlas";
const source = `${directory}/opencode.json`;
const request: Request = {
  directory,
  items: [
    { kind: "plugin", name: "workspace-tools", source, detail: "" },
    { kind: "mcp", name: "notes", source, detail: "notes-server --local" },
    { kind: "env", name: "NOTES_HOME", source, detail: "" },
    { kind: "permission", name: "", source, detail: "read: allow" },
  ],
};

const allItems: Request = {
  directory,
  items: [
    ...request.items,
    { kind: "plugin", name: "", source: `${directory}/.opencode/plugins/local.ts`, detail: "" },
    { kind: "package", name: "notes-tools@1.2.3", source, detail: "" },
    { kind: "config", name: "", source, detail: "" },
    { kind: "lsp", name: "typescript", source, detail: "typescript-language-server --stdio" },
    { kind: "formatter", name: "prettier", source, detail: "prettier --write" },
    { kind: "shell", name: "", source, detail: "/bin/zsh" },
    { kind: "file", name: `${directory}/.env.local`, source, detail: "" },
    { kind: "permission", name: "review", source, detail: "edit: ask" },
  ],
};

export const changedOpenCodeTrustRequest: Request = {
  directory,
  items: [
    { kind: "env", name: "NOTES_HOME", source, detail: "" },
    { kind: "file", name: `${directory}/notes/settings.json`, source, detail: "" },
  ],
};

const longRequest: Request = {
  directory: `/projects/${"workspace-configuration-".repeat(7)}atlas`,
  items: [
    { kind: "mcp", name: "notes", source, detail: `notes-server --config=/projects/${"workspace-configuration-".repeat(7)}notes.json` },
  ],
};

export const OPEN_CODE_TRUST_DIALOG_UNIT = "open-code-trust-dialog";

const frame = { width: 1280, height: 800, direction: "ltr", locale: "en" } as const;
const state = (
  suffix: string,
  request: Request | null,
  options: Partial<Omit<OpenCodeTrustDialogState, "id" | "props">> = {},
): OpenCodeTrustDialogState => ({ ...frame, ...options, id: `${OPEN_CODE_TRUST_DIALOG_UNIT}-${suffix}`, props: { request } });

export const openCodeTrustDialogStates = [
  state("base", request),
  state("closed", null),
  state("empty", { directory, items: [] }),
  state("all-items", allItems),
  state("narrow", longRequest, { width: 390, locale: "de" }),
  state("rtl", request, { direction: "rtl", locale: "ar" }),
  state("pending", request, { outcome: "pending" }),
  state("failure", request, { outcome: "failed" }),
  state("changes", request, { outcome: "changed" }),
];

export function openCodeTrustDialogState(id: string | null | undefined) {
  return openCodeTrustDialogStates.find((state) => state.id === id) ?? openCodeTrustDialogStates[0];
}
