import { describe, expect, it, vi } from 'vitest';

import { createPageAnswers, createRenderPageAction, renderPageImageSources } from './render-page.js';

describe('renderPageImageSources', () => {
  it('reports local clips once without granting them image bytes or listing hosted videos', async () => {
    const run = createRenderPageAction({ isEnabled: async () => true, pageAnswers: createPageAnswers(), hasUnreadChat: async () => false });
    const result = await run({ html: `
      <video src="/tmp/demo.mp4"></video><video src="/tmp/demo.mp4#t=3"></video>
      <video><source src="./demo.webm"><source src='file:///tmp/movie.MOV'></video>
      <video src=C:/demo.m4v></video>
      <video src="https://example.com/clip.mp4"></video><video src="//cdn.test/clip.mp4"></video>
    ` }, { sessionId: 'ses_1', callId: 'call_1' });
    expect(result.images.shown).toBe(0);
    expect(result.images.notShown.map(({ src }) => src)).toEqual(['/tmp/demo.mp4', './demo.webm', 'file:///tmp/movie.MOV', 'C:/demo.m4v']);
    expect(result.images.notShown[0].reason).toMatch(/srcdoc.*Markdown/);
    expect(renderPageImageSources('<video src="/tmp/demo.mp4"></video>')).toEqual([]);
  });

  it('does not report a commented-out video or a source of an audio player as a hidden video', async () => {
    const run = createRenderPageAction({ isEnabled: async () => true, pageAnswers: createPageAnswers(), hasUnreadChat: async () => false });
    const show = (html) => run({ html }, { sessionId: 'ses_1', callId: 'call_1' });
    const other = `
      <!-- <video src="/tmp/old.mp4"></video> -->
      <audio controls><source src="/tmp/voice.webm"></audio>
    `;
    expect((await show(other)).images).toBeUndefined();
    const mixed = await show(`<video><source src="/tmp/before.mp4"></video>${other}<VIDEO><SOURCE SRC="/tmp/after.mp4"></VIDEO>`);
    expect(mixed.images.notShown.map(({ src }) => src)).toEqual(['/tmp/before.mp4', '/tmp/after.mp4']);
  });

  it('reports a video whose attribute holds an angle bracket or that a script draws, but not one in JSON or a text field', async () => {
    const run = createRenderPageAction({ isEnabled: async () => true, pageAnswers: createPageAnswers(), hasUnreadChat: async () => false });
    const result = await run({ html: `
      <video title="before > after" src="/tmp/demo.mp4"></video>
      <script type="application/json">{"example":"<video src='/tmp/json.mp4'></video>"}</script>
      <textarea><video src="/tmp/text.mp4"></video></textarea>
      <script>document.body.innerHTML += '<video src="/tmp/drawn.mp4"></video>';</script>
    ` }, { sessionId: 'ses_1', callId: 'call_1' });
    expect(result.images.notShown.map(({ src }) => src)).toEqual(['/tmp/demo.mp4', '/tmp/drawn.mp4']);
  });

  it('reads a quoted path that holds a quote other than the one around it, as a folder name can', () => {
    expect(renderPageImageSources(`<img src="C:/preview/chef's/icon.png">`)).toEqual(["C:/preview/chef's/icon.png"]);
    expect(renderPageImageSources(`<script>const shot = 'C:/preview/chef"s/icon.png';</script>`)).toEqual(['C:/preview/chef"s/icon.png']);
  });

  it('needs the closing quote of the string it opened, so prose before a path is not one', () => {
    expect(renderPageImageSources("<p>Don't look at /tmp/a.png here</p>")).toEqual([]);
    expect(renderPageImageSources('<img src="/tmp/unclosed.png')).toEqual([]);
  });

  it('still reads the unquoted url() form', () => {
    expect(renderPageImageSources('<div style="background:url(/tmp/chef.png)"></div>')).toEqual(['/tmp/chef.png']);
  });
});

describe('a share the agent wrote outside share', () => {
  // From a real turn: the model called the render tool with action "share" and
  // put recipients beside ui. The page showed as an ordinary one, nothing went
  // out, and the agent told the user it had been sent.
  it('refuses recipients beside the page instead of showing it unshared', async () => {
    const page = { ui: 'root = Text("Which day?")', recipients: ['bee@example.com'] };
    const sharing = (available) => createRenderPageAction({ isEnabled: async () => true, pageAnswers: createPageAnswers(), hasUnreadChat: async () => false, sharePages: { isAvailable: () => available } });
    await expect(sharing(true)(page, {})).rejects.toThrow('recipients belongs inside share');
    await expect(sharing(false)(page, {})).rejects.toThrow('enterprise mode');
  });
});

describe('draw acknowledgement for a page that does not wait', () => {
  const context = { sessionId: 'ses_1', callId: 'call_1' };
  const page = { ui: 'root = Stack([Text("hi")])', title: 'Probe' };
  const createAction = () => {
    const pageAnswers = createPageAnswers();
    const run = createRenderPageAction({ isEnabled: async () => true, pageAnswers, hasUnreadChat: async () => false });
    // The chat may draw the page only once the server accepted it, and reports right away here.
    const action = (input, report = () => {}) => run(input, { ...context, onAccepted: report });
    return { action, run, pageAnswers };
  };

  it('returns the parser errors instead of shown when the client cannot draw the ui', async () => {
    const { action, pageAnswers } = createAction();
    const result = await action({ ...page, ui: 'root = Stack([missingThing])' }, () => pageAnswers.answer({ ...context, notDrawn: ['Undefined names: missingThing'] }));
    expect(result).toMatchObject({
      title: 'Probe',
      answer: { answered: false, reason: 'ui-not-drawn' },
      note: expect.stringContaining('Undefined names: missingThing'),
    });
    expect(result).not.toHaveProperty('shown');
  });

  it('returns shown when the client draws the ui', async () => {
    const { action, pageAnswers } = createAction();
    await expect(action(page, () => pageAnswers.answer({ ...context, drawn: true }))).resolves.toMatchObject({ shown: true, title: 'Probe' });
  });

  it('never accepts a refused request, so the chat keeps its row', async () => {
    const { run } = createAction();
    const onAccepted = vi.fn();
    await expect(run({ ...page, html: '<p>hi</p>' }, { ...context, onAccepted })).rejects.toThrow('not both');
    expect(onAccepted).not.toHaveBeenCalled();
  });

  it('says the draw is unconfirmed when no client reports in time, also when one reports late', async () => {
    vi.useFakeTimers();
    try {
      const { action, pageAnswers } = createAction();
      const pending = action(page);
      await vi.advanceTimersByTimeAsync(3000);
      const result = await pending;
      expect(result).toMatchObject({ drawn: 'unconfirmed', title: 'Probe' });
      expect(result).not.toHaveProperty('shown');
      expect(pageAnswers.answer({ ...context, drawn: true })).toEqual({ drawn: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it('says the draw is unconfirmed when the turn ends first', async () => {
    const { action, pageAnswers } = createAction();
    await expect(action(page, () => pageAnswers.release('ses_1'))).resolves.toMatchObject({ drawn: 'unconfirmed' });
  });
});
