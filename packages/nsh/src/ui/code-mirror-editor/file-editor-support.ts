import { cleanup, effect, signal, untracked } from "nsh";
import type { EditorDecoration, EditorDefinitionRequest, EditorDiagnostic, EditorPosition, EditorRef } from "nsh/base";

import { gitBaselineTarget } from "@/components/views/files/gitBaselineTarget";
import type { GitAPI } from "@/lib/api/types";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { captureRuntimeInstance } from "../../state/runtime-switch";
import { findJsonSyntaxError, isLintedJsonPath, MAX_LINTED_CHARS } from "./json-syntax";
import { relativeImportAt, resolveRelativeImport } from "./import-links";
import type { ImportResolution, ListDirectoryNames } from "./import-links";
import { diffLines } from "./line-diff";

const RECOMPUTE_DELAY_MS = 300;
const LINT_DELAY_MS = 500;
const MAX_DIFFED_CHARS = 1_000_000;
const GUTTER = { added: "bg-status-success", modified: "bg-status-info", deleted: "bg-status-error" } as const;

type Options = {
  /** The selected file's absolute path, or null. */
  path: () => string | null;
  /** The project directory and the repository the Git panel selected. */
  projectDirectory: () => string;
  gitDirectory: () => string | null;
  /** Changes when the file's Git status entry or HEAD changes, as React's baseline key. */
  gitStatusKey: () => string | null;
  /** Whether Git lists the file as new (untracked or added), so an empty baseline is real. */
  isNewInGit: () => boolean;
  git: () => Pick<GitAPI, "getGitFileDiff"> | undefined;
  /** The context panel directory owning the file's tab. */
  panelRoot: () => string;
  text: () => string;
  colors?: () => GitGutterColors;
  view: () => EditorRef | undefined;
  listDirectory: ListDirectoryNames;
  openFile: (panelRoot: string, path: string) => void;
  reportImport: (resolution: Exclude<ImportResolution, { status: "found" }>, specifier: string) => void;
  jsonSyntaxMessage: () => string;
};

const editorText = (value: string) => value.replace(/\r\n/g, "\n");

type GitGutterColors = Partial<Record<keyof typeof GUTTER, string>>;
type GitGutterOptions = Pick<Options, "path" | "projectDirectory" | "gitDirectory" | "gitStatusKey" | "isNewInGit" | "git" | "text" | "colors">;

function positionAt(text: string, offset: number): EditorPosition {
  const before = text.slice(0, offset);
  const line = before.split("\n").length - 1;
  return { line, column: offset - (before.lastIndexOf("\n") + 1) };
}

function lineEnd(lines: readonly string[], line: number): EditorPosition {
  return { line, column: lines[line]?.length ?? 0 };
}

/** Git change marks for the editor's gutter: the lines a change covers, a boundary for deleted lines. */
export function gitChangeDecorations(baseline: string, current: string, colors?: GitGutterColors): EditorDecoration[] {
  const lines = current.split("\n");
  return diffLines(baseline, current).map((hunk) => {
    const color = colors?.[hunk.kind];
    const gutter = color ? { style: { backgroundColor: color } } : { class: GUTTER[hunk.kind] };
    if (hunk.kind === "deleted") {
      const at = hunk.line < lines.length ? { line: hunk.line, column: 0 } : lineEnd(lines, lines.length - 1);
      return { range: { start: at, end: at }, gutter };
    }
    const last = hunk.line + hunk.count - 1;
    // An empty last line ends at the next line's start, so the range still covers it.
    const end = lines[last] === "" && last + 1 < lines.length ? { line: last + 1, column: 0 } : lineEnd(lines, last);
    return { range: { start: { line: hunk.line, column: 0 }, end }, gutter };
  });
}

export function createFileGitGutter(options: GitGutterOptions) {
  const baseline = signal<{ key: string; text: string } | null>(null);
  const decorations = signal<{ key: string; marks: EditorDecoration[] } | null>(null);

  effect(() => {
    const target = gitBaselineTarget(options.path(), options.projectDirectory(), options.gitDirectory());
    const key = options.gitStatusKey();
    const git = options.git();
    baseline.set(null);
    if (!target || !key || !git?.getGitFileDiff) return;
    let cancelled = false;
    const sameRuntime = captureRuntimeInstance();
    const current = () => !cancelled && sameRuntime() && untracked(options.gitStatusKey) === key;
    git.getGitFileDiff(target.directory, { path: target.relativePath })
      .then((diff) => {
        if (!current()) return;
        const usable = !diff.isBinary && !diff.submodule && (diff.original !== "" || untracked(options.isNewInGit));
        if (usable) baseline.set({ key, text: editorText(diff.original) });
      })
      .catch(() => {
        if (current()) baseline.set(null);
      });
    return () => { cancelled = true; };
  });

  effect(() => {
    const base = baseline();
    const key = options.gitStatusKey();
    const text = editorText(options.text());
    const colors = options.colors?.();
    if (!base || base.key !== key || Math.max(base.text.length, text.length) > MAX_DIFFED_CHARS) {
      decorations.set(null);
      return;
    }
    const timer = setTimeout(() => decorations.set({ key: base.key, marks: gitChangeDecorations(base.text, text, colors) }), RECOMPUTE_DELAY_MS);
    return () => clearTimeout(timer);
  });

  return () => {
    const current = decorations();
    return current && current.key === options.gitStatusKey() ? current.marks : undefined;
  };
}

/** Git gutter, JSON syntax check, relative-import navigation and preview pinning. */
export function createFileEditorSupport(options: Options) {
  const decorations = createFileGitGutter(options);
  const diagnostics = signal<EditorDiagnostic[]>([]);
  let pendingImport = 0;
  cleanup(() => { pendingImport += 1; });

  effect(() => {
    const path = options.path();
    const text = editorText(options.text());
    if (!path || !isLintedJsonPath(path) || text.length > MAX_LINTED_CHARS) {
      diagnostics.set([]);
      return;
    }
    const timer = setTimeout(() => {
      const at = findJsonSyntaxError(text);
      if (at === null) {
        diagnostics.set([]);
        return;
      }
      const to = at < text.length && text[at] !== "\n" ? at + 1 : at;
      diagnostics.set([{ range: { start: positionAt(text, at), end: positionAt(text, to) }, severity: "error", message: untracked(options.jsonSyntaxMessage) }]);
    }, LINT_DELAY_MS);
    return () => clearTimeout(timer);
  });

  const onDefinitionRequest = (event: EditorDefinitionRequest) => {
    const fromFile = untracked(options.path);
    const panelRoot = untracked(options.panelRoot);
    const view = untracked(options.view);
    if (!fromFile || !panelRoot) return;
    const text = editorText(untracked(options.text));
    const link = relativeImportAt(text, event.offset);
    if (!link) return;
    if (event.trigger === "hover") {
      view?.presentDefinitionLink(event.id, { start: positionAt(text, link.start), end: positionAt(text, link.end) });
      return;
    }
    const token = ++pendingImport;
    const sameRuntime = captureRuntimeInstance();
    void resolveRelativeImport(fromFile, link.specifier, options.listDirectory).then((resolution) => {
      if (token !== pendingImport || !sameRuntime() || untracked(options.path) !== fromFile) return;
      if (resolution.status === "found") options.openFile(panelRoot, resolution.path);
      else options.reportImport(resolution, link.specifier);
    });
  };

  // Editing a preview tab keeps it, as React pins it on input, delete, undo, redo and move.
  const onUserEdit = () => {
    const path = untracked(options.path);
    const panelRoot = untracked(options.panelRoot);
    if (!path || !panelRoot) return;
    const key = normalizeContextPanelDirectoryKey(panelRoot);
    const state = useUIStore.getState();
    const preview = state.contextPanelByDirectory[key]?.tabs.find((tab) => tab.preview && tab.targetPath === path);
    if (preview) state.pinContextPanelTab(key, preview.id);
  };

  return { decorations: () => decorations() ?? [], diagnostics: () => diagnostics(), onDefinitionRequest, onUserEdit };
}
