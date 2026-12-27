import { EditorState } from "@codemirror/state";

import { readDocumentSymbols } from "@/lib/codemirror/documentSymbols";
import type { DocumentSymbol } from "@/lib/codemirror/documentSymbols";
import { languageByExtension, loadLanguageByExtension } from "@/lib/codemirror/languageByExtension";

const symbolsIn = (text: string, language: ReturnType<typeof languageByExtension>) =>
  language ? readDocumentSymbols(EditorState.create({ doc: text, extensions: language })) : [];

export function readFileSymbols(text: string, path: string): DocumentSymbol[] | Promise<DocumentSymbol[]> {
  const language = languageByExtension(path);
  return language ? symbolsIn(text, language) : loadLanguageByExtension(path).then((loaded) => symbolsIn(text, loaded));
}
