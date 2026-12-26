import { readFileSync } from 'node:fs';
import http from 'node:http';
import { parsePort } from './lib/port.js';
import { retry } from './lib/retry.js';

const settings = JSON.parse(readFileSync(process.env.SETTINGS_FILE ?? 'settings.json', 'utf8'));

const askOpenCode = (path) => retry(async () => {
  const response = await fetch(`${settings.openCodeUrl}${path}`);
  if (!response.ok) throw Object.assign(new Error(`OpenCode answered ${response.status}`), { status: response.status });
  return response.json();
});

http.createServer(async (request, response) => {
  if (request.url !== '/api/sessions') { response.statusCode = 404; return response.end(); }
  try {
    return response.end(JSON.stringify(await askOpenCode('/session')));
  } catch {
    response.statusCode = 502;
    return response.end(JSON.stringify({ error: 'OpenCode does not answer' }));
  }
}).listen(parsePort(settings.port), '127.0.0.1');
