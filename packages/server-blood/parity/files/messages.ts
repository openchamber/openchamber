// Messages the OpenCode stand-in holds for the image addresses. All names are invented.
const text = (value: string) => ({ type: 'text', text: value });
const tool = (id: string, name: string, state: unknown) => ({ type: 'tool', id, name, state });
const done = (value: unknown) => ({ status: 'completed', content: [text(typeof value === 'string' ? value : JSON.stringify(value))] });
const synthetic = (source: string, value: string, state = 'completed') => ({ type: 'synthetic', metadata: { source, state }, text: value });
const page = '<img src="/p/project/docs/pic.png"><img src=\'/p/out/outside.png\'><div style="background:url(/p/project/docs/not-there.png)"></div><script>const a = `/p/project/docs/fake.png`;</script>';

const messages: Record<string, unknown> = {
  msg_plain: { type: 'assistant', content: [text([
    '![one](docs/pic.png) ![two](<docs/with space.png> "title") ![three](docs/pic(1).png)',
    '![outside](/p/out/outside.png) ![file](file:///p/project/docs/pic.png) ![encoded](docs/with%20space.png)',
    '![fake](docs/fake.png) ![gone](docs/not-there.png) ![up](../out/outside.png) ![link](docs/link.png) ![clip](docs/clip.mp4)',
    '![ref][Some  Label] ![short][] ![bare] \\![escaped](docs/escaped.png) ![query](docs/pic.png?x=1#y) ![folder](docs) ![text](docs/noext)',
    '[some label]: docs/reference.png "t"', '[short]: <docs/short.png>', '[bare]: docs/bare.png',
    '```', '![fenced](docs/fenced.png)', '```', '`![code](docs/code.png)` after ![web](https://example.invalid/a.png)',
  ].join('\n'))] },
  msg_text: { type: 'assistant', text: 'Here: ![one](docs/pic.png)' },
  msg_user: { type: 'user', text: '![one](docs/pic.png)' },
  msg_odd: { id: 'msg_else', type: 'assistant', text: '![one](docs/pic.png)' },
  msg_page: { type: 'assistant', content: [
    tool('call_page', 'openchamber_render', { input: { action: 'render.page', parameters: { html: page } } }),
    tool('call_flat', 'openchamber_render', { input: { html: page } }),
    tool('call_spilled', 'openchamber_render', { input: { action: JSON.stringify({ parameters: { html: page } }) } }),
    tool('call_execute', 'execute', { status: 'completed', content: [], metadata: { toolCalls: [
      { tool: 'openchamber_render', input: { html: page }, metadata: { openchamberCallID: 'call_inner' } },
      { tool: 'openchamber_image', status: 'completed', metadata: { openchamberCallID: 'call_made', openchamber: { action: 'image.generate', ok: true, images: [{ path: '/p/project/docs/made.png' }] } } },
    ] } }),
  ] },
  msg_tools: { type: 'assistant', content: [
    tool('call_shot', 'openchamber_web', done({ ok: true, action: 'browser.capture', data: { path: 'docs/shot.png' } })),
    tool('call_image', 'openchamber_image', done({ ok: true, action: 'image.generate', data: { images: [{ path: '/p/project/docs/made.png' }, { path: '/p/out/outside.png' }] } })),
    tool('call_bad', 'openchamber_web', done({ ok: false, action: 'browser.capture', data: { path: 'docs/pic.png' } })),
    tool('call_exec', 'execute', done(JSON.stringify(JSON.stringify({ ok: true, action: 'browser.capture', data: { path: '/p/project/docs/link.png' } })))),
  ] },
  msg_image: synthetic('generate_image', 'Saved image: /p/out/outside.png (1024x1024).'),
  msg_images: synthetic('generate_image', 'Saved 2 images: /p/project/docs/pic.png, /p/out/outside.png (1024x1024, 2 files).'),
  msg_video: synthetic('generate_video', 'Saved video: /p/project/docs/clip.mp4.'),
  msg_videos: synthetic('generate_video', 'Saved 2 videos: /p/project/docs/clip.mp4, /p/out/clip.webm.'),
  msg_working: synthetic('generate_image', 'Saved image: /p/out/outside.png (1024x1024).', 'running'),
};

// The stand-in asks this for a message address. Undefined leaves its own answer.
export const messageAnswer = (path: string): { status: number; body: unknown } | undefined => {
  const [, session, id] = /^\/api\/session\/([^/]+)\/message\/([^/]+)$/.exec(path) ?? [];
  if (session !== 'ses_images' || !id) return undefined;
  if (id === 'msg_broken') return { status: 500, body: { error: 'Broken' } };
  const body = messages[id];
  if (!body) return { status: 404, body: { error: 'Message not found' } };
  const message = { id, time: { created: 1700000000000 }, ...(body as object) };
  return { status: 200, body: id === 'msg_text' ? message : { data: message } };
};
