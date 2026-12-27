import { expect, test } from "nsh/test";

import { loadMermaidRenderers } from "@/components/chat/markdown/mermaidRenderers";

import { resolveSvgVariables } from "../../src/ui/svg-variables";

const COLORS = { bg: "#ffffff", fg: "#000000", line: "#707070", accent: "#b04010", muted: "#707070", surface: "#f0f0f0", border: "#d0d0d0", transparent: true };

const drawn = async (source: string) => resolveSvgVariables((await loadMermaidRenderers()).renderMermaidSVG(source, COLORS));

test("the words on an arrow sit on the diagram's background, not on black", () => {
  const svg = resolveSvgVariables(`<svg style="--bg:#ffffff;--fg:#000000;--muted:#707070"><style>
    --_text-sec: var(--muted, color-mix(in srgb, var(--fg) 60%, var(--bg)));
    --_line: var(--line, color-mix(in srgb, var(--fg) 50%, var(--bg)));
    --_inner-stroke: color-mix(in srgb, var(--fg) 12%, var(--bg));
  </style><rect fill="var(--bg)" stroke="var(--_inner-stroke)" /><text fill="var(--_text-sec)">yes</text><path stroke="var(--_line)" /></svg>`);
  expect(svg).toContain('<rect fill="#ffffff" stroke="#e0e0e0" /><text fill="#707070">yes</text><path stroke="#808080" />');
});

test("no sequence or chart keeps a color the engine cannot read", async () => {
  for (const source of [
    "sequenceDiagram\n  A->>B: hi\n  Note over A: n\n  loop again\n  B-->>A: yes\n  end",
    "xychart-beta\n  x-axis [a, b]\n  bar [3, 5]\n  bar [1, 2]\n  line [2, 4]",
  ]) {
    const svg = await drawn(source);
    expect(svg).not.toContain("var(");
    expect(svg).not.toContain("color-mix");
  }
});

test("a chart's bars take their color mixed with the background", async () => {
  expect(await drawn("xychart-beta\n  x-axis [a, b]\n  bar [3, 5]")).toContain("fill: #ebcfc3;");
});
