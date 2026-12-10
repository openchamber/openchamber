import { describe, expect, test } from "bun:test";
import { remarkDisclosures } from "@/components/chat/markdown/remarkDisclosures";
const pointAt = (source, offset) => {
  const lines = source.slice(0, offset).split(/\r\n|\r|\n/);
  return { line: lines.length, column: lines[lines.length - 1].length + 1, offset };
};
const at = (source, start, end) => ({ start: pointAt(source, start), end: pointAt(source, end) });
const fakeParse = (input) => {
  const bom = input.startsWith("\uFEFF");
  const source = bom ? input.slice(1) : input;
  const children = [];
  const re = /[^\n]+(?:\n[^\n]+)*/g;
  for (let m = re.exec(source);m; m = re.exec(source)) {
    const start = m.index;
    const end = start + m[0].length;
    const block = m[0];
    if (/^\s*</.test(block))
      children.push({ type: "html", value: block, position: at(source, start, end) });
    else if (block.startsWith(">"))
      children.push({ type: "blockquote", children: [{ type: "paragraph", children: [{ type: "text", value: block.replace(/^> ?/gm, ""), position: at(source, start + 2, end) }], position: at(source, start + 2, end) }], position: at(source, start, end) });
    else
      children.push({ type: "paragraph", children: [{ type: "text", value: block, position: at(source, start, end) }], position: at(source, start, end) });
  }
  return { type: "root", children, position: at(source, 0, source.length) };
};
const run = (source) => {
  const processor = { parse: fakeParse };
  const transformer = remarkDisclosures.call(processor);
  const tree = fakeParse(source);
  transformer(tree, { toString: () => source });
  return tree;
};

describe("remarkDisclosures", () => {
  test("no html", () => {
    expect(run(`Just a paragraph.

Another one.`));
  });
  test("html that is not details", () => {
    expect(run("<div>hello</div>"));
  });
  test("simple details", () => {
    expect(run(`<details><summary>Title</summary>

Body text

</details>`));
  });
  test("open details", () => {
    expect(run(`<details open><summary>Open one</summary>

Body

</details>`));
  });
  test("open with value", () => {
    expect(run(`<details open="open"><summary>T</summary>

B

</details>`));
  });
  test("heading summary", () => {
    expect(run(`<details><summary><h3 class="x">Heading title</h3></summary>

Body

</details>`));
  });
  test("empty summary", () => {
    expect(run(`<details><summary></summary>

Body

</details>`));
  });
  test("unclosed details runs to the end", () => {
    expect(run(`<details><summary>T</summary>

Body one

Body two`));
  });
  test("nested details", () => {
    expect(run(`<details><summary>Outer</summary>

<details><summary>Inner</summary>

Deep

</details>

After inner

</details>

Outside`));
  });
  test("closing tag inside a fence is ignored", () => {
    expect(run(`<details><summary>F</summary>

\`\`\`
</details>
\`\`\`

still body

</details>`));
  });
  test("closing tag inside inline code is ignored", () => {
    expect(run(`<details><summary>C</summary>

use \`</details>\` here

</details>`));
  });
  test("indented or escaped closing tag is ignored", () => {
    expect(run(`<details><summary>I</summary>

    </details>

\\</details>

</details>`));
  });
  test("unclosed fence", () => {
    expect(run(`<details><summary>U</summary>

~~~
</details>`));
  });
  test("text after closing tag on same block", () => {
    expect(run(`<details><summary>S</summary>

Body

</details>
Trailing`));
  });
  test("leading BOM", () => {
    expect(run(`\uFEFF<details><summary>B</summary>

Body

</details>`));
  });
  test("blockquote with details", () => {
    expect(run(`> <details><summary>Q</summary>
>
> quoted body
>
> </details>`));
  });
  test("unicode summary", () => {
    expect(run(`<details><summary>Деталі \uD83D\uDD0D</summary>

Тіло

</details>`));
  });
});
