import { EditorState } from "@codemirror/state";

import { readDocumentSymbols } from "@/lib/codemirror/documentSymbols";
import type { DocumentSymbol } from "@/lib/codemirror/documentSymbols";
import { languageByExtension, loadLanguageByExtension } from "@/lib/codemirror/languageByExtension";

export async function readFileSymbols(text: string, path: string): Promise<DocumentSymbol[]> {
  const language = languageByExtension(path) ?? await loadLanguageByExtension(path);
  return language ? readDocumentSymbols(EditorState.create({ doc: text, extensions: language })) : [];
}
