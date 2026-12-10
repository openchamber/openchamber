import { describe, expect, test } from "bun:test";
import { DANGLING_CALL_ERROR } from "@/components/chat/uiBlocks/danglingCall";
import { escapeStrayQuotes, localizedProblem, STRAY_QUOTE_ERROR } from "@/components/chat/uiBlocks/strayQuote";
const t = (key) => `t:${key}`;

describe("STRAY_QUOTE_ERROR", () => {
  test("constant", () => {
    expect(STRAY_QUOTE_ERROR);
  });
});

describe("localizedProblem", () => {
  test("stray quote error", () => {
    expect(localizedProblem(STRAY_QUOTE_ERROR, t));
  });
  test("dangling call error", () => {
    expect(localizedProblem(DANGLING_CALL_ERROR, t));
  });
  test("unknown uppercase component", () => {
    expect(localizedProblem('Unknown component "Chart" at line 2', t));
  });
  test("unknown lowercase component", () => {
    expect(localizedProblem('Unknown component "chart"', t));
  });
  test("other problem passes through", () => {
    expect(localizedProblem("Something else broke", t));
  });
  test("empty problem", () => {
    expect(localizedProblem("", t));
  });
});

describe("escapeStrayQuotes", () => {
  test("empty input", () => {
    expect(escapeStrayQuotes(""));
  });
  test("no strings", () => {
    expect(escapeStrayQuotes("root = Stack([a])"));
  });
  test("well-formed string", () => {
    expect(escapeStrayQuotes('a = Text("hello")'));
  });
  test("inner quotes around a word", () => {
    expect(escapeStrayQuotes('a = Text("say "hi" now")'));
  });
  test("inner quote glued to text", () => {
    expect(escapeStrayQuotes('a = Text("the "best"")'));
  });
  test("unterminated after stray quote", () => {
    expect(escapeStrayQuotes('a = Text("it"s fine)'));
  });
  test("single quotes inner", () => {
    expect(escapeStrayQuotes("a = Text('don't stop')"));
  });
  test("two separate args", () => {
    expect(escapeStrayQuotes('a = Row("x", "y")'));
  });
  test("string not in value position", () => {
    expect(escapeStrayQuotes('"a "b" c"'));
  });
  test("between spans a newline", () => {
    expect(escapeStrayQuotes(`a = Text("x"
b"y")`));
  });
  test("between leaves expression", () => {
    expect(escapeStrayQuotes('a = Text("x" ) "y")'));
  });
  test("between with balanced brackets", () => {
    expect(escapeStrayQuotes('a = Text("x" [b] "y")'));
  });
  test("between does not touch a quote", () => {
    expect(escapeStrayQuotes('a = Text("x" b "y")'));
  });
  test("quote inside a comment", () => {
    expect(escapeStrayQuotes(`# say "hi" there
a = Text("ok")`));
  });
  test("slash comment at end", () => {
    expect(escapeStrayQuotes('a = Text("ok") // "x'));
  });
  test("already escaped quote", () => {
    expect(escapeStrayQuotes('a = Text("say \\"hi\\" now")'));
  });
  test("mixed quote kinds", () => {
    expect(escapeStrayQuotes(`a = Text("it's" 'x')`));
  });
  test("after colon", () => {
    expect(escapeStrayQuotes('a = Card({title: "the "x" one"})'));
  });
  test("unicode content", () => {
    expect(escapeStrayQuotes('a = Text("кажу "привіт" \uD83D\uDC4B")'));
  });
  test("three stray quotes in a row", () => {
    expect(escapeStrayQuotes('a = Text("a "b" c "d" e")'));
  });
});
