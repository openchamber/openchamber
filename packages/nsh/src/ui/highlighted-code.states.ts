export type HighlightedCodeState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { code: string; language: string; wrap?: boolean; preserveLineEndings?: boolean; transparent?: boolean };
};

const TS = 'export const greet = (name: string): string => {\n  return `Hello, ${name}!`;\n};\n';
const LONG = "git log --oneline --graph --decorate --all --since=2.weeks --author=\"someone with a long name\" -- packages/ui/src/components/code";

export const highlightedCodeStates: readonly HighlightedCodeState[] = [
  { id: "highlighted-code-ts", width: 420, direction: "ltr", props: { code: TS, language: "typescript" } },
  { id: "highlighted-code-bash-wrap", width: 280, direction: "ltr", props: { code: LONG, language: "bash", wrap: true } },
  { id: "highlighted-code-bash-scroll", width: 280, direction: "ltr", props: { code: LONG, language: "bash" } },
  { id: "highlighted-code-unknown", width: 420, direction: "ltr", props: { code: "plain <text> & \"quotes\"\nsecond line", language: "no-such-language" } },
  { id: "highlighted-code-empty-language", width: 420, direction: "ltr", props: { code: "no language given", language: "" } },
  { id: "highlighted-code-upper", width: 420, direction: "ltr", props: { code: "{ \"ok\": true, \"count\": 3 }", language: "JSON" } },
  { id: "highlighted-code-crlf", width: 420, direction: "ltr", props: { code: "first\r\nsecond\r\nthird", language: "text", preserveLineEndings: true } },
  { id: "highlighted-code-transparent", width: 420, direction: "ltr", props: { code: "echo done", language: "bash", transparent: true, wrap: true } },
  { id: "highlighted-code-rtl", width: 420, direction: "rtl", props: { code: "const label = \"مرحبا\";", language: "javascript" } },
];
