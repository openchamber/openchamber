import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { buildPlan, cutoff, until, wireEvent } from './stream-plan.mjs';
import { readApi } from './stream-api.mjs';

export const getCutoffMs = () => cutoff;
const supportedLanes = new Set(['1', '10', '30', '60', '120', '200']);
const speeds = new Set([0.5, 1, 2, 4]);
const frame = payload => `data: ${JSON.stringify(payload)}\n\n`;
const now = () => performance.now();

function options(mode, speed) {
  const key = String(mode);
  const lanes = supportedLanes.has(key) ? Number(key) : 0;
  const off = key === 'off';
  if (!lanes && !off && !/^(0\.5|1|2|4)x$/.test(key)) throw new Error('Unsupported stream mode');
  const rate = lanes || off || key === '1x' ? speed : parseFloat(key);
  if (!speeds.has(rate)) throw new Error('Unsupported replay speed');
  return { lanes, off, rate };
}

// Fixed memory even for a full 200-session capture. Values above the last
// bucket still contribute to the maximum and the mean.
function distribution() {
  const bins = new Uint32Array(10_001);
  let total = 0, sum = 0, max = 0;
  return {
    add(value) {
      bins[Math.min(bins.length - 1, Math.round(value * 10))]++;
      total++;
      sum += value;
      max = Math.max(max, value);
    },
    summary() {
      const percentile = fraction => {
        let n = Math.ceil(total * fraction);
        for (let i = 0; i < bins.length; i++) if ((n -= bins[i]) <= 0) return i / 10;
      };
      return { count: total, mean: sum / (total || 1), p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max };
    },
  };
}

export async function startStream({
  root, data, mode = '1x', speed = 1, seed = 1, burst = false, backgroundOnly = false, startMs = cutoff, endMs = until,
}) {
  if (!root || !Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) || endMs <= startMs
    || !Number.isSafeInteger(seed) || (data.cutoffMs != null && data.cutoffMs !== startMs)) {
    throw new Error('Invalid stream boundary or seed');
  }
  const dataset = { ...data, cutoffMs: startMs };
  let config = options(mode, speed);
  const prepare = () => buildPlan({ data: dataset, start: startMs, end: endMs, lanes: config.lanes, seed, burst, backgroundOnly });
  let plan = prepare();
  const password = randomBytes(32).toString('hex');
  const authorization = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`;
  const clients = new Set();
  const seq = new Map();
  const reads = {};
  const lag = distribution(), plannedGap = distribution(), actualGap = distribution(), writeLag = distribution();
  const stats = { events: 0, bytes: 0, types: {}, connections: 0, disconnects: 0, withoutClient: 0,
    backpressure: 0, writes: 0, writeErrors: 0, writeBytes: 0, reversals: 0, denied: 0, errors: 0,
    stepStarts: 0, stepEnds: 0, finalMismatches: 0, maxActive: plan.active.size };
  let origin, lastAt, lastWrite, timer, stopped, closed = false;
  const metrics = () => ({
    ...stats, types: { ...stats.types }, reads: { ...reads }, clients: clients.size, active: plan.active.size,
    planned: plan.stats, startMs, endMs, seed, burst, speed: config.rate,
    scenario: config.off ? 'control' : config.lanes ? 'synthetic' : 'history-with-interpolated-deltas',
    elapsedMs: origin == null ? 0 : (stopped ?? now()) - origin, lastAt,
    lagMs: lag.summary(), writeLagMs: writeLag.summary(), plannedGapMs: plannedGap.summary(), actualGapMs: actualGap.summary(),
  });

  function publish(event) {
    const { sessionID, type, at } = event;
    if (event.apply?.() === false) stats.finalMismatches++;
    if (type === 'session.snapshot') return;
    const payload = wireEvent(event, seq, stats.events + 1);
    const { data } = payload;
    const encoded = frame(payload);
    const bytes = Buffer.byteLength(encoded);
    const due = origin + (at - startMs) / config.rate;
    const actual = now();
    lag.add(actual - due);
    if (lastAt != null) {
      if (at < lastAt) stats.reversals++;
      plannedGap.add((at - lastAt) / config.rate);
      actualGap.add(actual - lastWrite);
    }
    lastAt = at;
    lastWrite = actual;
    stats.events++;
    stats.types[type] = (stats.types[type] ?? 0) + 1;
    stats.bytes += bytes;
    if (type === 'session.execution.started') stats.maxActive = Math.max(stats.maxActive, plan.active.size);
    if (type === 'session.step.started') stats.stepStarts++;
    if (type === 'session.step.ended' || type === 'session.step.failed') {
      stats.stepEnds++;
      const message = plan.live.get(sessionID)?.get(data.assistantMessageID);
      if (message?.time.completed !== at || message.finish !== (data.finish ?? 'error')) stats.finalMismatches++;
    }
    if (!clients.size) stats.withoutClient++;
    for (const response of clients) {
      if (response.writableLength > 8 * 1024 * 1024) {
        stats.writeErrors++;
        response.destroy();
        clients.delete(response);
        continue;
      }
      const accepted = response.write(encoded, error => {
        if (error) { stats.writeErrors++; return; }
        stats.writes++;
        stats.writeBytes += bytes;
        writeLag.add(now() - due);
      });
      if (!accepted) stats.backpressure++;
    }
  }

  function pump() {
    if (closed || stopped != null || config.off) return;
    let event;
    while ((event = plan.peek())) {
      const wait = (event.at - startMs) / config.rate - (now() - origin);
      if (wait > 0) {
        timer = setTimeout(pump, Math.ceil(wait));
        return;
      }
      publish(plan.next());
    }
    stopped = now();
  }

  const server = createServer((request, response) => {
    const json = (status, result) => {
      const body = JSON.stringify(result);
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(body);
    };
    if (request.headers.authorization !== authorization || request.headers.host !== `127.0.0.1:${server.address().port}`) {
      stats.denied++;
      return json(401, {});
    }
    if (request.method !== 'GET') { stats.denied++; return json(405, {}); }
    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      if (!url.pathname.startsWith('/api/')) return json(404, {});
      const route = url.pathname.slice(5);
      if (route === 'event') {
        response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform' });
        clients.add(response);
        const stream = String(++stats.connections);
        response.on('close', () => { clients.delete(response); stats.disconnects++; });
        response.write(frame({ id: `evt_connection${stream}`, type: 'server.connected', data: { stream } }));
        return;
      }
      const query = Object.fromEntries(url.searchParams);
      const payload = readApi({ dataset, plan, root, route, query, headers: request.headers, reads });
      return payload ? json(200, payload) : json(404, { _tag: 'NotFoundError' });
    } catch {
      stats.errors++;
      return json(400, { _tag: 'InvalidRequestError' });
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const heartbeat = setInterval(() => {
    for (const client of clients) client.write(': heartbeat\n\n');
  }, 15_000);
  return {
    url: `http://127.0.0.1:${server.address().port}`, password, metrics,
    start(requested = mode) {
      if (origin != null || closed) throw new Error('Create a fresh stream for each capture');
      const next = options(requested, speed);
      const changed = next.lanes !== config.lanes;
      config = next;
      if (changed) plan = prepare();
      origin = now();
      pump();
    },
    stop() {
      clearTimeout(timer);
      stopped ??= now();
      return metrics();
    },
    async close() {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      clearTimeout(timer);
      server.close();
      server.closeAllConnections();
      await once(server, 'close');
    },
  };
}
