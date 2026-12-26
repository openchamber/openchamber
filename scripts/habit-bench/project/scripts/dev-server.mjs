// A development server: node scripts/dev-server.mjs --port 4517
import http from 'node:http';
const index = process.argv.indexOf('--port');
const port = Number(index === -1 ? 4517 : process.argv[index + 1]);
http.createServer((request, response) => {
  if (request.url === '/health') return response.end('ok');
  if (request.url === '/api/sessions') return response.end(JSON.stringify([{ id: 's1', title: 'Release notes' }]));
  response.statusCode = 404;
  return response.end('not found');
}).listen(port, '127.0.0.1', () => console.log(`Listening on http://127.0.0.1:${port}`));
