import { batch, cleanup, computed, effect, signal, untracked } from "nsh";
import type { EditorDecoration, EditorDefinitionRequest, EditorDiagnostic, EditorEdit, EditorPosition, EditorRef } from "nsh/base";

import { gitBaselineTarget } from "@/components/views/files/gitBaselineTarget";
import type { GitAPI } from "@/lib/api/types";
import { withOpacity } from "@/lib/theme/color";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { captureRuntimeInstance } from "../../state/runtime-switch";
import { findJsonSyntaxError, isLintedJsonPath, MAX_LINTED_CHARS } from "./json-syntax";
import { relativeImportAt, resolveRelativeImport } from "./import-links";
import type { ImportResolution, ListDirectoryNames } from "./import-links";
import { hunkAtLine, mapHunk, matchingHunk, revertHunkEdit, shownOriginal } from "./git-hunks";
import { diffLines } from "./line-diff";
import type { LineHunk } from "./line-diff";

const RECOMPUTE_DELAY_MS = 300;
const LINT_DELAY_MS = 500;
const MAX_DIFFED_CHARS = 1_000_000;
const OPEN_HUNK_TINT = 0.12;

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
  colors: () => GitGutterColors;
  view: () => EditorRef | undefined;
  listDirectory: ListDirectoryNames;
  openFile: (panelRoot: string, path: string) => void;
  reportImport: (resolution: Exclude<ImportResolution, { status: "found" }>, specifier: string) => void;
  jsonSyntaxMessage: () => string;
};

const editorText = (value: string) => value.replace(/\r\n/g, "\n");

type GitGutterColors = Record<LineHunk["kind"], string>;
type GitGutterOptions = Pick<Options, "path" | "projectDirectory" | "gitDirectory" | "gitStatusKey" | "isNewInGit" | "git" | "text" | "colors">;

function positionAt(text: string, offset: number): EditorPosition {
  const before = text.slice(0, offset);
  const line = before.split("\n").length - 1;
  return { line, column: offset - (before.lastIndexOf("\n") + 1) };
}

function lineEnd(lines: readonly string[], line: number): EditorPosition {
  return { line, column: lines[line]?.length ?? 0 };
}

export type OpenGitHunk = { kind: LineHunk["kind"]; afterLine: number; above: boolean; original: string[] };

export type GitHunks = {
  open: () => OpenGitHunk | null;
  toggleAt: (line: number) => void;
  close: () => void;
  revertEdit: () => EditorEdit | null;
  removedColor: () => string;
};

/** Git change marks for the editor's gutter: the lines a change covers, a boundary for deleted lines. */
export function gitChangeDecorations(hunks: readonly LineHunk[], current: string, colors: GitGutterColors, open?: LineHunk | null): EditorDecoration[] {
  const lines = current.split("\n");
  return hunks.map((hunk) => {
    const color = colors[hunk.kind];
    const style = { backgroundColor: color };
    if (hunk.kind === "deleted") {
      const above = lineEnd(lines, hunk.line - 1);
      const at = hunk.line > 0 && above.column > 0 ? above : { line: hunk.line, column: 0 };
      return { range: { start: at, end: at }, gutter: { style, placement: "before" } };
    }
    const last = hunk.line + hunk.count - 1;
    // An empty last line ends at the next line's start, so the range still covers it.
    const end = lines[last] === "" && last + 1 < lines.length ? { line: last + 1, column: 0 } : lineEnd(lines, last);
    const range = { start: { line: hunk.line, column: 0 }, end };
    return { range, gutter: { style }, lineStyle: hunk === open ? { backgroundColor: withOpacity(color, OPEN_HUNK_TINT) } : undefined };
  });
}

export function createFileGitGutter(options: GitGutterOptions) {
  const place = () => options.gitStatusKey() ? gitBaselineTarget(options.path(), options.projectDirectory(), options.gitDirectory()) : null;
  const target = computed(() => {
    const at = place();
    return at && JSON.stringify([at.directory, at.relativePath]);
  });
  const baseline = signal<{ target: string; text: string } | null>(null);
  const changes = signal<{ target: string; text: string; hunks: LineHunk[] } | null>(null);
  const opened = signal<{ hunk: LineHunk; text: string } | null>(null);

  effect(() => {
    const at = place();
    const file = target();
    const key = options.gitStatusKey();
    const git = options.git();
    if (untracked(baseline)?.target !== file) baseline.set(null);
    if (!at || !file || !git?.getGitFileDiff) {
      baseline.set(null);
      return;
    }
    let cancelled = false;
    const sameRuntime = captureRuntimeInstance();
    const current = () => !cancelled && sameRuntime() && untracked(options.gitStatusKey) === key;
    git.getGitFileDiff(at.directory, { path: at.relativePath })
      .then((diff) => {
        if (!current()) return;
        const usable = !diff.isBinary && !diff.submodule && (diff.original !== "" || untracked(options.isNewInGit));
        baseline.set(usable ? { target: file, text: editorText(diff.original) } : null);
      })
      .catch(() => {
        if (current()) baseline.set(null);
      });
    return () => { cancelled = true; };
  });

  let diffed: ReturnType<typeof baseline> = null;
  effect(() => {
    const base = baseline();
    const text = editorText(options.text());
    if (!base || base.target !== target() || Math.max(base.text.length, text.length) > MAX_DIFFED_CHARS) {
      batch(() => {
        changes.set(null);
        opened.set(null);
      });
      return;
    }
    const timer = setTimeout(() => {
      diffed = base;
      const hunks = diffLines(base.text, text);
      const open = untracked(opened);
      const hunk = open && matchingHunk(hunks, mapHunk(open.text, text, open.hunk));
      batch(() => {
        changes.set({ target: base.target, text, hunks });
        opened.set(hunk && { hunk, text });
      });
    }, base === diffed ? RECOMPUTE_DELAY_MS : 0);
    return () => clearTimeout(timer);
  });

  const shown = () => {
    const current = changes();
    return current && current.target === target() ? current : null;
  };
  const openNow = () => {
    const open = opened();
    return open && shown() && mapHunk(open.text, editorText(options.text()), open.hunk);
  };
  const hunks: GitHunks = {
    open: computed(() => {
      const hunk = openNow();
      if (!hunk) return null;
      return { kind: hunk.kind, afterLine: Math.max(1, hunk.line + hunk.count), above: hunk.line + hunk.count === 0, original: shownOriginal(hunk) };
    }),
    toggleAt: (line) => untracked(() => {
      const base = baseline();
      const last = shown();
      if (!base || !last) return;
      const text = editorText(options.text());
      const found = text === last.text ? last.hunks : diffLines(base.text, text);
      const hunk = hunkAtLine(found, line);
      if (!hunk) return;
      const open = openNow();
      const same = open !== null && matchingHunk([hunk], open) !== null;
      batch(() => {
        changes.set({ target: last.target, text, hunks: found });
        opened.set(same ? null : { hunk, text });
      });
    }),
    close: () => opened.set(null),
    revertEdit: () => untracked(() => {
      const hunk = openNow();
      return hunk && revertHunkEdit(editorText(options.text()), hunk);
    }),
    removedColor: () => options.colors().deleted,
  };
  return {
    decorations: () => {
      const current = shown();
      return current ? gitChangeDecorations(current.hunks, current.text, options.colors(), opened()?.hunk) : undefined;
    },
    hunks,
  };
}

/** Git gutter, JSON syntax check, relative-import navigation and preview pinning. */
export function createFileEditorSupport(options: Options) {
  const gitGutter = createFileGitGutter(options);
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

  return { decorations: () => gitGutter.decorations() ?? [], gitHunks: gitGutter.hunks, diagnostics: () => diagnostics(), onDefinitionRequest, onUserEdit };
}
