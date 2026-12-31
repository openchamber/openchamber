const server = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch(req) {
    if (req.headers.get('authorization') !== `Bearer ${process.env.OPENCHAMBER_SERVICE_TOKEN}`) {
      return new Response(null, { status: 401 });
    }
    return Response.json({ version: '1.0.0', pid: process.pid, path: new URL(req.url).pathname });
  },
});
console.log(server.port);
