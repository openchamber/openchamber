// What a page hears while OpenCode takes its time.
import { scene } from './scene.ts';
scene({ name: 'access, slow OpenCode', start: false, steps: async (run) => {
  const look = async () => JSON.stringify((JSON.parse((await run.ask({ path: '/api/version' })).body) as { compatibility: unknown }).compatibility);
  for (const wait of [700, 2500]) {
    run.scene({ 'GET /openapi.json': { json: { paths: { '/api/session/{sessionID}/revert/conversation-only': { post: {} } } }, wait } });
    await run.start();
    run.note(`document after ${wait} ms`, await look());
    // Blood asks for the document again in the background and knows about a second later than the old server.
    await Bun.sleep(6000);
    run.note(`document after ${wait} ms, asked again`, await look());
    await run.stop();
  }
} });
