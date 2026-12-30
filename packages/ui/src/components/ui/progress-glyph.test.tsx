import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { renderToStaticMarkup } from 'react-dom/server';

import { ClockPausedContext } from '@/hooks/clockPausedContext';
import { ProgressGlyph, type Activity } from './progress-glyph';
import { GLYPH_CUTS } from './progressGlyphArt';

const STATES: Activity[] = ['running', 'workflow', 'subagent', 'shell', 'image', 'pullRequest', 'extensionWait', 'projectAction', 'question', 'permission'];
const OPACITY_ONLY = new Set(['oc-glyph-node', 'oc-glyph-blink', 'oc-glyph-fade']);

test('every glyph takes its moving part out of the icon, so the part is never drawn twice', () => {
  for (const [state, [icon, rest]] of Object.entries(GLYPH_CUTS)) {
    expect({ state, cut: rest.length < icon.length && rest.length > 0 }).toEqual({ state, cut: true });
  }
});

test('a glyph under a paused clock holds still', () => {
  const markup = (paused: boolean) => renderToStaticMarkup(
    <ClockPausedContext.Provider value={paused}><ProgressGlyph state="running" /></ClockPausedContext.Provider>,
  );
  expect(markup(true)).toContain('data-paused=""');
  expect(markup(false)).not.toContain('data-paused');
});

test('glyphs draw only paths, which keep their fill inside buttons where index.css clears circles and rects', () => {
  for (const state of STATES) {
    const markup = renderToStaticMarkup(<ProgressGlyph state={state} />);
    expect({ state, clearedInButtons: /<(rect|circle|ellipse|polygon)\b/.test(markup) }).toEqual({ state, clearedInButtons: false });
  }
});

// Chromium keeps a transform animation on an SVG element off the compositor at
// any device scale other than 1, so a part that moves is an HTML layer and
// only opacity animates inside an svg.
test('inside an svg a glyph part animates opacity only, and every glyph has a part that moves', () => {
  const window = new Window();
  try {
    for (const state of STATES) {
      const host = window.document.createElement('div');
      host.innerHTML = renderToStaticMarkup(<ProgressGlyph state={state} />);
      const animated = [...host.querySelectorAll('[class*="oc-glyph-"]')];
      const transformedInSvg = animated
        .filter((element) => element.closest('svg'))
        .flatMap((element) => [...element.classList].filter((name) => name.startsWith('oc-glyph-') && !OPACITY_ONLY.has(name)));
      expect({ state, moves: animated.length > 0, transformedInSvg }).toEqual({ state, moves: true, transformedInSvg: [] });
    }
  } finally {
    void window.happyDOM.close();
  }
});
