export function eventSource() {
  const trace = [];
  let invalid = false;
  const check = () => {
    if (invalid) throw new Error('Wrong upstream event route: expected GET /api/event, not /api/global/event');
  };
  return {
    trace, check,
    handle(req, start, refused = () => {}) {
      const path = new URL(req.url).pathname;
      if (path !== '/api/event' && path !== '/api/global/event') return null;
      trace.push(`${req.method} ${path}`);
      if (path !== '/api/event' || req.method !== 'GET') {
        invalid = true;
        refused();
        return new Response(null, { status: path === '/api/event' ? 405 : 404 });
      }
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(': open\n\n'));
          start(controller);
        },
      }), { headers: { 'content-type': 'text/event-stream' } });
    },
  };
}
