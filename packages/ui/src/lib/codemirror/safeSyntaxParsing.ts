import { Language, LanguageSupport, StreamLanguage, ensureSyntaxTree, language, syntaxTree } from '@codemirror/language';
import { EditorState, Prec, type Extension } from '@codemirror/state';

type Parser = Language['parser'];
type PartialParse = ReturnType<Parser['startParse']>;
type Tree = ReturnType<Parser['parse']>;

const plainTextParser = StreamLanguage.define({
  token(stream) {
    stream.skipToEnd();
    return null;
  },
}).parser;

const plainTextTrees = new WeakSet<Tree>();

function withPlainTextFallback(start: () => PartialParse, startPlainText: () => PartialParse): PartialParse {
  let partial: PartialParse;
  let plainText = false;
  let stoppedAt: number | null = null;
  const switchToPlainText = () => {
    plainText = true;
    partial = startPlainText();
    if (stoppedAt !== null) partial.stopAt(stoppedAt);
  };
  try {
    partial = start();
  } catch {
    switchToPlainText();
  }

  const attempt = <Result,>(operation: (parse: PartialParse) => Result): Result => {
    if (!plainText) {
      try {
        return operation(partial);
      } catch {
        switchToPlainText();
      }
    }
    return operation(partial);
  };

  return {
    get parsedPos() { return attempt((parse) => parse.parsedPos); },
    get stoppedAt() { return stoppedAt; },
    stopAt(position) {
      attempt((parse) => parse.stopAt(position));
      stoppedAt = position;
    },
    advance() {
      const tree = attempt((parse) => parse.advance());
      if (plainText && tree) plainTextTrees.add(tree);
      return tree;
    },
  };
}

class GuardedLanguage extends Language {
  constructor(private readonly original: Language) {
    const { parser } = original;
    const syntaxFragments = (fragments: Parameters<Parser['startParse']>[1]) =>
      fragments?.filter(({ tree }) => !plainTextTrees.has(tree));
    const guardedParser: Parser = {
      createParse: (input, fragments, ranges) => withPlainTextFallback(
        () => parser.createParse(input, syntaxFragments(fragments) ?? [], ranges),
        () => plainTextParser.createParse(input, [], ranges),
      ),
      startParse: (input, fragments, ranges) => withPlainTextFallback(
        () => parser.startParse(input, syntaxFragments(fragments), ranges),
        () => plainTextParser.startParse(input, undefined, ranges),
      ),
      parse: (...args) => {
        const parse = guardedParser.startParse(...args);
        for (;;) {
          const tree = parse.advance();
          if (tree) return tree;
        }
      },
    };
    super(original.data, guardedParser, [], original.name);
  }

  override get allowsNesting() { return this.original.allowsNesting; }
}

const languageOverrides = new WeakMap<Language, Extension>();

function findLanguage(extension: Extension): Language | undefined {
  if (extension instanceof LanguageSupport) return extension.language;
  if (extension instanceof Language) return extension;
  if (Array.isArray(extension)) {
    for (const child of extension) {
      const found = findLanguage(child);
      if (found) return found;
    }
  }
  return undefined;
}

export function guardEditorLanguage(extensions: Extension[]): Extension {
  const original = findLanguage(extensions);
  if (!original) return extensions;
  let override = languageOverrides.get(original);
  if (!override) {
    const guarded = new GuardedLanguage(original);
    override = [
      Prec.highest(language.of(guarded)),
      EditorState.languageData.of((state) => (
        state.facet(language) === guarded && plainTextTrees.has(syntaxTree(state)) ? state.facet(original.data) : []
      )),
    ];
    languageOverrides.set(original, override);
  }
  return [override, extensions];
}

export function safelyEnsureSyntaxTree(state: EditorState, upto: number, timeoutMs: number): ReturnType<typeof ensureSyntaxTree> {
  try {
    return ensureSyntaxTree(state, upto, timeoutMs);
  } catch {
    return null;
  }
}
