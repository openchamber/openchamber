const server = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  async fetch(req) {
    if (req.headers.get('authorization') !== `Bearer ${process.env.OPENCHAMBER_SERVICE_TOKEN}`) {
      return new Response(null, { status: 401 });
    }
    const path = new URL(req.url).pathname;
    if (path === '/pending') {
      await Bun.write(`${process.env.OPENCHAMBER_SERVICE_DATA_DIR}/pending`, 'started');
      await Bun.sleep(10000);
    }
    return Response.json({ version: '2.0.0', pid: process.pid, path });
  },
});
console.log(server.port);
