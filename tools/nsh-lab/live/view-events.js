// Only sealed synthetic views register this worker. Their event endpoints have
// a connection frame and keepalives; all session data comes from guarded reads.
const encode = new TextEncoder();
const subscribers = new Map();
const worker = new URL(self.location.href);
const generation = worker.searchParams.get("generation");
const version = Number(worker.searchParams.get("version"));
let timer;
let probe;

self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

function binding() {
  if (!probe) {
    probe = fetch("/view-binding.json", {cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4000)})
      .then(async response => {
        if (response.status === 404 || response.status === 410) return "foreign";
        if (response.status !== 200) return "offline";
        const value = await response.json().catch(() => null);
        return value?.generation === generation && value.version === version ? "current" : "foreign";
      })
      .catch(() => "offline")
      .finally(() => { probe = undefined; });
  }
  return probe;
}

function unsubscribe(controller) {
  if (subscribers.delete(controller) && !subscribers.size) {
    clearInterval(timer);
    timer = undefined;
  }
}

async function heartbeat() {
  const state = await binding();
  for (const [controller, controlStream] of subscribers) {
    if (state === "current") {
      const frame = controlStream
        ? `data: ${JSON.stringify({type: "openchamber:heartbeat", properties: {timestamp: Date.now()}})}\n\n`
        : ": connected\n\n";
      controller.enqueue(encode.encode(frame));
    }
    else {
      unsubscribe(controller);
      controller.close();
    }
  }
  if (state === "foreign") await self.registration.unregister();
}

async function subscribe(request, clientId) {
  const state = await binding();
  if (state === "foreign") {
    await self.registration.unregister();
    return fetch(request);
  }
  if (state !== "current") return new Response(null, {status: 503, headers: {"X-Lab-Stream-Client": clientId}});
  let subscriber;
  const stream = new ReadableStream({
    start(controller) {
      subscriber = controller;
      subscribers.set(controller, new URL(request.url).pathname === "/api/openchamber/events");
      controller.enqueue(encode.encode('data: {"type":"server.connected","properties":{}}\n\n'));
      timer ??= setInterval(heartbeat, 10000);
    },
    cancel() { unsubscribe(subscriber); },
  });
  return new Response(stream, {headers: {"Content-Type": "text/event-stream", "Cache-Control": "no-store",
    "X-Lab-Stream-Client": clientId}});
}

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (/^nsh-[a-f0-9]{32}\.localhost$/.test(worker.hostname) && generation && Number.isInteger(version) && version > 0 &&
      event.request.method === "GET" && url.origin === worker.origin &&
      (url.pathname === "/api/event" || url.pathname === "/api/openchamber/events")) {
    event.respondWith(subscribe(event.request, event.clientId));
  }
});
