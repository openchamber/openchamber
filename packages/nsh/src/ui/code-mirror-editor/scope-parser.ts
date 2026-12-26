import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import type { ChangeSpec } from "@codemirror/state";
import type { EditorFoldRange } from "nsh/base";

import { symbolKindOf } from "@/lib/codemirror/documentSymbols";
import { languageByExtension, loadLanguageByExtension } from "@/lib/codemirror/languageByExtension";

const PARSE_SLICE_MS = 5;

type Tree = NonNullable<ReturnType<typeof ensureSyntaxTree>>;

function changeBetween(before: string, after: string): ChangeSpec {
  const limit = Math.min(before.length, after.length);
  let start = 0;
  while (start < limit && before.charCodeAt(start) === after.charCodeAt(start)) start += 1;
  let end = 0;
  while (end < limit - start && before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end)) end += 1;
  return { from: start, to: before.length - end, insert: after.slice(start, after.length - end) };
}

function declarationScopes(tree: Tree, doc: EditorState["doc"]): EditorFoldRange[] {
  const scopes: EditorFoldRange[] = [];
  tree.iterate({
    enter: (ref) => {
      const line = doc.lineAt(ref.from);
      if (ref.to <= line.to) return false;
      const kind = symbolKindOf(ref.node);
      if (kind && kind !== "heading") scopes.push({ startLine: line.number - 1, endLine: doc.lineAt(ref.to - 1).number - 1 });
      return true;
    },
  });
  return scopes;
}

export async function createScopeParser(path: string) {
  const language = languageByExtension(path) ?? await loadLanguageByExtension(path);
  let state: EditorState | null = null;
  let text = "";

  return (next: string, found: (scopes: EditorFoldRange[]) => void): (() => void) => {
    if (!language) {
      found([]);
      return () => undefined;
    }
    const giveUp = () => {
      state = null;
      found([]);
    };
    let current: EditorState;
    try {
      current = state ? state.update({ changes: changeBetween(text, next) }).state : EditorState.create({ doc: next, extensions: language });
    } catch (error) {
      console.warn("[files] Could not read where the file's functions end", error);
      giveUp();
      return () => undefined;
    }
    state = current;
    text = next;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const step = () => {
      let tree: Tree | null;
      try {
        tree = ensureSyntaxTree(current, current.doc.length, PARSE_SLICE_MS);
      } catch (error) {
        console.warn("[files] Could not read where the file's functions end", error);
        giveUp();
        return;
      }
      if (tree) found(declarationScopes(tree, current.doc));
      else timer = setTimeout(step, 0);
    };
    step();
    return () => clearTimeout(timer);
  };
}
