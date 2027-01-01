// What the lists of Voice settings say while OpenCode is still starting. Used by stand.ts --late=<ms>.
const asks: [string, string, unknown?][] = [
  ['GET', '/api/voice/key-providers'], ['GET', '/api/voice/opencode/models'], ['GET', '/api/tts/status'], ['GET', '/api/voice/keys'],
  ['POST', '/api/tts/voices', { baseURL: 'https://speech.example.com/v1' }], ['GET', '/api/dictation/status'],
  ['POST', '/api/voice/opencode/speech', { text: 'Hi', model: 'acme/tts-1' }], ['GET', '/api/provider'],
];
export async function early(name: string, url: string, cookie: string, late: number) {
  const began = Date.now();
  const lines = new Map<string, string[]>(asks.map(([method, target]) => [`${method} ${target}`, []]));
  const waits: Promise<unknown>[] = [];
  while (Date.now() - began < late + 12_000) {
    const at = Date.now() - began;
    for (const [method, target, body] of asks) waits.push(fetch(url + target, { method, headers: { cookie, origin: url, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
      .then(async (answer) => lines.get(`${method} ${target}`)?.push(`${String(at).padStart(6)} ms: ${answer.status} after ${Date.now() - began - at} ms ${(await answer.text()).slice(0, 130)}`)));
    await Bun.sleep(1000);
  }
  await Promise.allSettled(waits);
  for (const [ask, list] of lines) console.log(`${name} ${ask}\n${list.toSorted().join('\n')}`);
}
