import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { ClockPausedContext } from '@/hooks/clockPausedContext';
import { ProgressGlyph, type Activity } from './progress-glyph';
import { GLYPH_CUTS } from './progressGlyphArt';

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
  const states: Activity[] = ['running', 'workflow', 'subagent', 'shell', 'image', 'pullRequest', 'extensionWait', 'projectAction', 'question', 'permission'];
  for (const state of states) {
    const markup = renderToStaticMarkup(<ProgressGlyph state={state} />);
    expect({ state, clearedInButtons: /<(rect|circle|ellipse|polygon)\b/.test(markup) }).toEqual({ state, clearedInButtons: false });
  }
});
