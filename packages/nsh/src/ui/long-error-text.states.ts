const detail = "The provider could not complete the request. ";
const thousand = detail.repeat(24).slice(0, 999) + ".";
const lines = Array.from({ length: 200 }, (_, index) => `Failure ${index + 1}: ${detail.trimEnd()}`);

export const longErrorTextStates = [
  { id: "short", text: "Model unavailable" },
  { id: "chars-1000", text: thousand },
  { id: "chars-1001-expanded", text: thousand + "!" },
  { id: "chars-1001-collapsed", text: thousand + "!" },
  { id: "unicode-cut", text: detail.repeat(10).slice(0, 399) + "😀" + thousand },
  { id: "six-lines", text: lines.join("\n") },
  { id: "scroll-cap", text: lines.join("\n") },
] as const;
