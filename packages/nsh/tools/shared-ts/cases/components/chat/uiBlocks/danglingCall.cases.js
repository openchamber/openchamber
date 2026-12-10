import { describe, expect, test } from "bun:test";
import { closeDanglingCalls, DANGLING_CALL_ERROR } from "@/components/chat/uiBlocks/danglingCall";

describe("DANGLING_CALL_ERROR", () => {
  test("constant", () => {
    expect(DANGLING_CALL_ERROR);
  });
});

describe("closeDanglingCalls", () => {
  test("empty input", () => {
    expect(closeDanglingCalls(""));
  });
  test("balanced call", () => {
    expect(closeDanglingCalls("root = Stack([note])"));
  });
  test("call open at end of source", () => {
    expect(closeDanglingCalls("root = Stack([note]"));
  });
  test("call open then next statement", () => {
    expect(closeDanglingCalls(`root = Stack([note]
note = Text("hi")`));
  });
  test("call open then CRLF next statement", () => {
    expect(closeDanglingCalls(`root = Stack([note]\r
note = Text("hi")`));
  });
  test("two nested calls open at end", () => {
    expect(closeDanglingCalls("root = Stack(Card(a"));
  });
  test("two nested calls open across lines", () => {
    expect(closeDanglingCalls(`root = Stack(Card(a)
b = Text(x
c = Text(y)`));
  });
  test("open call followed by continuation line", () => {
    expect(closeDanglingCalls(`root = Stack(a,
  b)`));
  });
  test("open call whose next line is not a statement", () => {
    expect(closeDanglingCalls(`root = Stack(a
  b`));
  });
  test("open bracket is not repaired", () => {
    expect(closeDanglingCalls("root = Stack([a"));
  });
  test("open brace is not repaired", () => {
    expect(closeDanglingCalls("root = Stack({a: 1"));
  });
  test("open group paren is not repaired", () => {
    expect(closeDanglingCalls("x = (1 + 2"));
  });
  test("group paren after space but word before", () => {
    expect(closeDanglingCalls("x = Text  (1"));
  });
  test("mismatched closer", () => {
    expect(closeDanglingCalls("root = Stack(]"));
  });
  test("extra closer", () => {
    expect(closeDanglingCalls("root = Stack())"));
  });
  test("unterminated double quote", () => {
    expect(closeDanglingCalls('root = Text("hi'));
  });
  test("unterminated single quote", () => {
    expect(closeDanglingCalls("root = Text('hi"));
  });
  test("paren inside string ignored", () => {
    expect(closeDanglingCalls('root = Text("(("'));
  });
  test("escaped quote in string", () => {
    expect(closeDanglingCalls('root = Text("a \\" b"'));
  });
  test("trailing comma not completed", () => {
    expect(closeDanglingCalls("root = Stack(a,"));
  });
  test("ends with open paren", () => {
    expect(closeDanglingCalls("root = Stack("));
  });
  test("hash comment at end of open call line", () => {
    expect(closeDanglingCalls(`root = Stack(a # note
b = Text(c)`));
  });
  test("slash comment at end of open call line", () => {
    expect(closeDanglingCalls(`root = Stack(a // note
b = Text(c)`));
  });
  test("comment at end of file", () => {
    expect(closeDanglingCalls("root = Stack(a # trailing"));
  });
  test("comment lines skipped before next statement", () => {
    expect(closeDanglingCalls(`root = Stack(a
# c
// d

b = Text(c)`));
  });
  test("comment lines then continuation", () => {
    expect(closeDanglingCalls(`root = Stack(a
# c
  more`));
  });
  test("equality is not a statement start", () => {
    expect(closeDanglingCalls(`root = Stack(a
b == c`));
  });
  test("comment inside closed call", () => {
    expect(closeDanglingCalls(`root = Stack(a # x)
)`));
  });
  test("only a comment", () => {
    expect(closeDanglingCalls("# just a comment"));
  });
  test("call open with string last", () => {
    expect(closeDanglingCalls(`root = Text("hi"
x = 1`));
  });
  test("call open with closing bracket last", () => {
    expect(closeDanglingCalls(`root = Stack([a, b]
x = 1`));
  });
  test("dollar identifier", () => {
    expect(closeDanglingCalls("$x = $f($y"));
  });
  test("unicode argument", () => {
    expect(closeDanglingCalls('root = Text("привіт \uD83D\uDC4B"'));
  });
  test("outer and inner open, inner has site", () => {
    expect(closeDanglingCalls(`root = A(B(c
d = E()`));
  });
  test("tabs before paren", () => {
    expect(closeDanglingCalls("root = Stack\t(a"));
  });
  test("long input", () => {
    const body = Array.from({ length: 200 }, (_, i) => `n${i} = Text("v${i}")`).join(`
`);
    expect(closeDanglingCalls(`root = Stack([n0]
${body}`));
  });
});
