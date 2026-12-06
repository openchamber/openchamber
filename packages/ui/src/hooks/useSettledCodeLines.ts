import React from 'react';

type LineMarkup<Line> = {
  line: (line: Line) => string;
  lineContent: (line: Line) => string;
};

export const useSettledCodeLines = <Line,>(
  codeRef: React.RefObject<HTMLElement | null>,
  lines: Line[],
  markup: LineMarkup<Line>,
): Line[] => {
  const [initial] = React.useState(lines);
  const shown = React.useRef(initial);
  React.useLayoutEffect(() => {
    const code = codeRef.current;
    const previous = shown.current;
    if (!code || previous === lines) return;
    shown.current = lines;
    const kept = Math.min(previous.length, lines.length, code.children.length);
    for (let index = 0; index < kept; index += 1) {
      if (lines[index] !== previous[index]) code.children[index].innerHTML = markup.lineContent(lines[index]);
    }
    while (code.children.length > lines.length) code.lastElementChild?.remove();
    if (lines.length > kept) {
      const template = code.ownerDocument.createElement('template');
      template.innerHTML = lines.slice(code.children.length).map(markup.line).join('');
      code.appendChild(template.content);
    }
  }, [codeRef, lines, markup]);
  return initial;
};
