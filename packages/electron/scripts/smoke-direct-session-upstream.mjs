import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

export const FIXTURE_SERVER_ID = 'fixture-server-8152';
export const PREVIEW_GRANT = 'preview-grant-8152';
export const PREVIEW_GRANT_B = 'preview-grant-sibling';
export const GUEST_FRAME_GRANT = 'guest-frame-grant-8152';
export const GUEST_FRAME_GRANT_B = 'guest-frame-sibling';

const PNG_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const SVG_DOCUMENT = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>document.title="SVG-SCRIPT-RAN"</script><rect width="10" height="10"/></svg>');
const HTML_DOCUMENT = Buffer.from('<script>document.title="HTML-SCRIPT-RAN"</script>html');
const FONT_BYTES = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'ui', 'src', 'lib', 'ghostty', 'fonts', 'SymbolsNerdFontMono-Regular.woff2'));
const WAV_BYTES = (() => {
  const samples = 8000;
  const data = Buffer.alloc(samples * 2);
  for (let index = 0; index < samples; index += 1) {
    data.writeInt16LE(Math.round(Math.sin((index / 8000) * 2 * Math.PI * 440) * 8000), index * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(16000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
})();

const buildPdf = () => {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const content = 'BT /F1 18 Tf 30 250 Td (Direct session smoke PDF) Tj ET';
  objects[3] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  let out = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((body, index) => {
    offsets.push(out.length);
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'binary');
};

const serveRange = (request, response, bytes, contentType) => {
  const range = request.headers.range;
  if (!range) {
    response.writeHead(200, { 'content-type': contentType, 'accept-ranges': 'bytes', 'content-length': String(bytes.length) });
    response.end(bytes);
    return;
  }
  const match = /bytes=(\d+)-(\d*)/.exec(range);
  const start = Number(match?.[1] ?? 0);
  const end = match?.[2] ? Math.min(Number(match[2]), bytes.length - 1) : bytes.length - 1;
  if (start >= bytes.length) {
    response.writeHead(416, { 'content-range': `bytes */${bytes.length}` });
    response.end();
    return;
  }
  const slice = bytes.subarray(start, end + 1);
  response.writeHead(206, {
    'content-type': contentType,
    'accept-ranges': 'bytes',
    'content-range': `bytes ${start}-${end}/${bytes.length}`,
    'content-length': String(slice.length),
  });
  response.end(slice);
};

export const startUpstreamServer = async ({ upstreamHits, state, getEdgeOrigin }) => {
  const pdfBytes = buildPdf();
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const pathname = url.pathname;
    upstreamHits.push({ pathname, search: url.search, headers: request.headers });
    if (pathname.endsWith('/health')) {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ status: 'ok', serverId: FIXTURE_SERVER_ID }));
      return;
    }
    if (pathname.endsWith('/api/json')) {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({
        ok: true,
        authorization: request.headers.authorization ?? null,
        cookie: request.headers.cookie ?? null,
      }));
      return;
    }
    if (pathname.endsWith('/api/events')) {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      response.write('data: {"n":1}\n\n');
      const timer = setTimeout(() => response.write('data: {"n":2}\n\n'), 120);
      response.on('close', () => {
        clearTimeout(timer);
        state.sseClosed += 1;
      });
      return;
    }
    if (pathname.endsWith('/api/fs/raw')) {
      const filePath = url.searchParams.get('path') || '';
      if (filePath === '/repo/picture.png') {
        serveRange(request, response, PNG_BYTES, 'image/png');
        return;
      }
      if (filePath === '/repo/book.pdf') {
        serveRange(request, response, pdfBytes, 'application/pdf');
        return;
      }
      if (filePath === '/repo/tone.wav') {
        serveRange(request, response, WAV_BYTES, 'audio/wav');
        return;
      }
      if (filePath === '/repo/font.woff2') {
        serveRange(request, response, FONT_BYTES, 'font/woff2');
        return;
      }
      if (filePath === '/repo/evil.png') {
        response.writeHead(200, { 'content-type': 'text/html' });
        response.end(HTML_DOCUMENT);
        return;
      }
    }
    if (pathname.endsWith('/api/guests/guest-1/icon.svg')) {
      serveRange(request, response, SVG_DOCUMENT, 'image/svg+xml');
      return;
    }
    if (pathname === '/app-page') {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(`<!doctype html><html><body>
        <img id="raster"><img id="svg"><img id="html">
        <iframe id="pdf-frame"></iframe><iframe id="svg-doc"></iframe>
        <iframe id="child" src="/child-page"></iframe>
        <script>
          window.__directSocketEvents = [];
          window.__OPENCHAMBER_DESKTOP__.listen('openchamber:direct-socket', (event) => {
            window.__directSocketEvents.push(event.payload);
          });
          window.__directSocketSummary = () => window.__directSocketEvents.map((entry) => {
            let bytes = null;
            if (entry.data && typeof entry.data === 'object') {
              if (Object.prototype.toString.call(entry.data) === '[object ArrayBuffer]') {
                bytes = Array.from(new Uint8Array(entry.data));
              } else if (ArrayBuffer.isView(entry.data)) {
                bytes = Array.from(new Uint8Array(entry.data.buffer, entry.data.byteOffset, entry.data.byteLength));
              }
            }
            return {
              socketId: entry.socketId,
              type: entry.type,
              code: entry.code ?? null,
              reason: entry.reason ?? null,
              protocol: entry.protocol ?? null,
              text: typeof entry.data === 'string' ? entry.data : null,
              bytes,
            };
          });
          window.mint = (url) => window.__OPENCHAMBER_DESKTOP__.directAssetUrl(url);
          window.mintDocument = (url) => window.__OPENCHAMBER_DESKTOP__.directDocumentUrl(url);
          window.loadImage = (id, url) => new Promise((resolve) => {
            const image = document.getElementById(id);
            image.onload = () => resolve({ ok: true, width: image.naturalWidth });
            image.onerror = () => resolve({ ok: false, width: 0 });
            image.src = url;
          });
          window.loadFrame = (id, url) => { document.getElementById(id).src = url; };
          window.loadAudio = (url) => new Promise((resolve) => {
            const audio = document.createElement('audio');
            audio.onloadedmetadata = () => resolve({ ok: true, duration: audio.duration });
            audio.onerror = () => resolve({ ok: false, duration: 0 });
            audio.src = url;
          });
          window.loadFont = async (url) => {
            try {
              const face = new FontFace('SmokeFont', 'url("' + url + '")');
              await face.load();
              document.fonts.add(face);
              return true;
            } catch {
              return false;
            }
          };
          window.fetchRange = async (url, range) => {
            const answer = await fetch(url, { headers: { Range: range } });
            const body = await answer.arrayBuffer();
            return { status: answer.status, contentRange: answer.headers.get('content-range'), length: body.byteLength };
          };
        </script>
      </body></html>`);
      return;
    }
    if (pathname === '/document-page') {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(`<!doctype html><html><body>
        <iframe id="preview-doc" sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads"></iframe>
        <iframe id="guest-doc" sandbox="allow-scripts"></iframe>
        <script>
          window.__frameMessages = [];
          window.addEventListener('message', (event) => {
            if (event.data && typeof event.data === 'object' && typeof event.data.type === 'string') {
              window.__frameMessages.push(event.data);
            }
          });
          window.loadDocumentFrame = (id, url) => { document.getElementById(id).src = url; };
          window.postToFrame = (id, message) => { document.getElementById(id).contentWindow.postMessage(message, '*'); };
        </script>
      </body></html>`);
      return;
    }
    if (pathname === '/child-page') {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(`<!doctype html><html><body><script>
        window.childMint = window.__OPENCHAMBER_DESKTOP__
          ? window.__OPENCHAMBER_DESKTOP__.directAssetUrl('${getEdgeOrigin()}/a/api/fs/raw?path=%2Frepo%2Fpicture.png')
          : 'no-bridge';
        window.childDocumentMint = window.__OPENCHAMBER_DESKTOP__
          ? window.__OPENCHAMBER_DESKTOP__.directDocumentUrl('${getEdgeOrigin()}/a/api/fs/preview/${PREVIEW_GRANT}/repo/site/index.html')
          : 'no-bridge';
      </script></body></html>`);
      return;
    }
    const preview = /\/api\/fs\/preview\/([^/]+)\/(.+)$/.exec(pathname);
    if (preview && (preview[1] === PREVIEW_GRANT || preview[1] === PREVIEW_GRANT_B)) {
      const filePath = `/${preview[2]}`;
      const documentHeaders = {
        'access-control-allow-origin': 'null',
        'cache-control': 'no-store',
        'content-security-policy': 'sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads',
        'x-content-type-options': 'nosniff',
      };
      if (preview[1] === PREVIEW_GRANT_B && filePath === '/repo/site/index.html') {
        response.writeHead(200, { ...documentHeaders, 'content-type': 'text/html; charset=utf-8' });
        response.end('<!doctype html><html><body><script>parent.postMessage({ type: "sibling-loaded", href: location.href }, "*");</script></body></html>');
        return;
      }
      if (preview[1] === PREVIEW_GRANT) {
        if (filePath === '/repo/site/index.html') {
          response.writeHead(200, { ...documentHeaders, 'content-type': 'text/html; charset=utf-8' });
          response.end('<!doctype html><html><head><link rel="stylesheet" href="style.css"><script src="app.js"></script></head><body><img id="pic" src="picture.png"></body></html>');
          return;
        }
        if (filePath === '/repo/site/app.js') {
          response.writeHead(200, { ...documentHeaders, 'content-type': 'text/javascript' });
          response.end(`
            const post = (message) => parent.postMessage(message, '*');
            let cookie = 'threw';
            try { cookie = document.cookie; } catch (error) {}
            const probe = async () => {
              const refused = await fetch('bad%2Fpath.png').then((answer) => answer.status, () => 'failed');
              post({
                type: 'preview-loaded',
                href: location.href,
                color: getComputedStyle(document.body).color,
                image: document.getElementById('pic').naturalWidth,
                cookie,
                refused,
              });
            };
            window.addEventListener('load', () => { void probe(); });
            window.addEventListener('message', (event) => {
              if (event.source !== parent || !event.data) return;
              if (event.data.type === 'load-script') {
                const script = document.createElement('script');
                script.src = event.data.url;
                script.onload = () => post({ type: 'script-loaded', url: event.data.url });
                script.onerror = () => post({ type: 'script-failed', url: event.data.url });
                document.body.appendChild(script);
              }
            });
          `);
          return;
        }
        if (filePath === '/repo/site/style.css') {
          response.writeHead(200, { ...documentHeaders, 'content-type': 'text/css' });
          response.end('body { color: rgb(4, 5, 6); }');
          return;
        }
        if (filePath === '/repo/site/picture.png') {
          serveRange(request, response, PNG_BYTES, 'image/png');
          return;
        }
      }
    }
    const guest = /\/api\/guest-files\/([^/]+)\/(.+)$/.exec(pathname);
    if (guest && (guest[1] === GUEST_FRAME_GRANT || guest[1] === GUEST_FRAME_GRANT_B)) {
      const packageSource = `http://${request.headers.host}/api/guest-files/${guest[1]}/`;
      const guestCsp = [
        'sandbox allow-scripts',
        "default-src 'none'",
        `script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' 'self' ${packageSource} data: blob:`,
        `style-src 'unsafe-inline' 'self' ${packageSource} data: blob:`,
        `img-src 'self' ${packageSource} data: blob:`,
        `font-src 'self' ${packageSource} data: blob:`,
        `media-src 'self' ${packageSource} data: blob:`,
        `worker-src 'self' ${packageSource} data: blob:`,
        `frame-src 'self' ${packageSource} data: blob:`,
        `connect-src ${packageSource}`,
        "object-src 'none'",
        "form-action 'none'",
      ].join('; ');
      if (guest[2] === 'index.html') {
        response.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': guestCsp,
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-store',
          'access-control-allow-origin': 'null',
        });
        response.end('<!doctype html><html><head><script src="guest.js"></script></head><body>guest</body></html>');
        return;
      }
      if (guest[2] === 'guest.js') {
        response.writeHead(200, { 'content-type': 'text/javascript', 'access-control-allow-origin': 'null' });
        response.end(`
          let cookie = 'threw';
          try { cookie = document.cookie; } catch (error) {}
          parent.postMessage({ type: 'guest-loaded', href: location.href, cookie }, '*');
          window.addEventListener('message', (event) => {
            if (event.source !== parent || !event.data || event.data.type !== 'load-script') return;
            const script = document.createElement('script');
            script.src = event.data.url;
            script.onload = () => parent.postMessage({ type: 'script-loaded', url: event.data.url }, '*');
            script.onerror = () => parent.postMessage({ type: 'script-failed', url: event.data.url }, '*');
            document.body.appendChild(script);
          });
        `);
        return;
      }
    }
    response.statusCode = 404;
    response.end('upstream-404');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, port: server.address().port };
};
