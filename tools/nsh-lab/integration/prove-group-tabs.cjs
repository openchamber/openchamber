const assert = require("node:assert/strict");
const fs = require("node:fs");

const [cdp, entry, gate, evidence, mode, settings, direct] = process.argv.slice(2);
const wait = async (check, timeout = 45000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = await check();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw Error("Timed out waiting for the browser");
};

async function tab(path, anchor, blocked = []) {
  let target;
  if (anchor) {
    const {targetId} = await anchor.call("Target.createTarget", {url: "about:blank", background: true});
    target = await wait(async () => (await fetch(`${cdp}/json/list`).then(r => r.json())).find(t => t.id === targetId));
  } else {
    target = await fetch(`${cdp}/json/new?about:blank`, {method: "PUT"}).then(r => r.json());
  }
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, {once: true});
    socket.addEventListener("error", reject, {once: true});
  });
  let id = 0;
  const pending = new Map();
  const diagnostic = [];
  const trace = [];
  socket.onmessage = event => {
    const data = JSON.parse(event.data);
    const p = data.params;
    const details = {
      "Network.requestWillBeSent": () => [p.requestId, p.type, p.request.method, p.request.url, p.initiator, p.frameId],
      "Network.responseReceived": () => [p.requestId, p.type, p.response.status, p.response.mimeType,
        p.response.protocol, p.response.connectionId, p.response.timing, p.response.fromServiceWorker,
        Object.entries(p.response.headers).find(([key]) => key.toLowerCase() === "x-lab-stream-client")?.[1]],
      "Network.loadingFailed": () => [p.requestId, p.errorText, p.blockedReason, p.canceled],
      "Network.loadingFinished": () => [p.requestId, p.encodedDataLength],
      "Runtime.exceptionThrown": () => [p.exceptionDetails.text, p.exceptionDetails.exception?.description],
      "Log.entryAdded": () => [p.entry.source, p.entry.level, p.entry.text],
      "Target.targetCreated": () => [p.targetInfo.type, p.targetInfo.url, p.targetInfo.targetId],
      "Target.targetDestroyed": () => [p.targetId],
    }[data.method];
    if (details && trace.length < 12000) trace.push([Date.now(), data.method, ...details()]);
    if (data.method === "Runtime.exceptionThrown" && diagnostic.length < 20) {
      diagnostic.push(data.params.exceptionDetails.exception?.description ?? data.params.exceptionDetails.text);
    }
    if (data.method === "Network.responseReceived" && data.params.response.status >= 400 && diagnostic.length < 20) {
      diagnostic.push(`${data.params.response.status} ${data.params.response.url}`);
    }
    if (data.id && pending.has(data.id)) {
      const [resolve, reject] = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) reject(Error(data.error.message));
      else resolve(data.result);
    }
  };
  function call(method, params) {
    const request = ++id;
    return new Promise((resolve, reject) => {
      pending.set(request, [resolve, reject]);
      socket.send(JSON.stringify({id: request, method, params}));
    });
  }
  const evaluate = async expression => {
    const answer = await call("Runtime.evaluate", {expression, returnByValue: true, awaitPromise: true});
    return answer.result.value;
  };
  await Promise.all([call("Runtime.enable"), call("Network.enable"), call("Log.enable"),
    call("Target.setDiscoverTargets", {discover: true})]);
  if (blocked.length) await call("Network.setBlockedURLs", {urls: blocked});
  await call("Page.addScriptToEvaluateOnNewDocument", {source: `
    globalThis.__proofVisibility = [];
    const record = () => __proofVisibility.push([Date.now(), document.visibilityState, document.hasFocus()]);
    record();
    document.addEventListener("visibilitychange", record);
    window.addEventListener("focus", record);
    window.addEventListener("blur", record);
  `});
  const url = new URL(path, entry).href;
  await call("Page.navigate", {url});
  return {evaluate, call, diagnostic, trace, url,
    closePage: () => fetch(`${cdp}/json/close/${target.id}`), close: () => socket.close()};
}

const pageState = t => t.evaluate(`(async()=>({url:location.href,boot:window.__lab,text:document.body?.innerText.slice(0,700),
  visibility:globalThis.__proofVisibility, focused:document.hasFocus(),
  form:!!document.querySelector('[data-testid="composer-live-form-toggle"]'),
  locks:await navigator.locks?.query(), serviceWorker:navigator.serviceWorker?.controller?.state,
  wasmAvailable:typeof WebAssembly==="object", isolated:crossOriginIsolated,
  wasmResources:performance.getEntriesByType("resource").filter(e=>e.name.includes(".wasm")).map(e=>e.name)}))()`);
const realmProbe = t => t.evaluate(`(async()=>{
  const inner = [...document.querySelectorAll("iframe")].map(frame=>frame.contentWindow).find(w=>{
    try { return w.__nsh_browser_realm; } catch { return false; }
  });
  return Promise.all([["outer", window], ["iframe", inner]].map(async ([kind, realm])=>{
    if (!realm) return {kind, missing:true};
    const url = new URL("/api/event?proofRealm="+kind, location.href);
    const abort = new AbortController();
    const timer = setTimeout(()=>abort.abort(), 4000);
    try {
      const res = await realm.fetch(url.href,{signal:abort.signal});
      return {kind, controller:realm.navigator.serviceWorker?.controller?.scriptURL, status:res.status,
        client:res.headers.get("X-Lab-Stream-Client")};
    } catch (error) {
      return {kind, controller:realm.navigator.serviceWorker?.controller?.scriptURL, error:String(error)};
    } finally { clearTimeout(timer); abort.abort(); }
  }));
})()`);

function openRequests(trace) {
  const pending = new Map();
  for (const [at, event, id, type, method, url] of trace) {
    if (event === "Network.requestWillBeSent") pending.set(id, {at, type, method, url});
    if (event === "Network.loadingFinished" || event === "Network.loadingFailed") pending.delete(id);
  }
  return [...pending.values()];
}

function applicationRequests(trace) {
  const requests = new Map();
  for (const item of trace) {
    const [, event, id, , , url] = item;
    if (event === "Network.requestWillBeSent" && /\/(?:form|message)(?:[/?]|$)/.test(url)) {
      requests.set(id, [item]);
    } else if (requests.has(id)) {
      requests.get(id).push(item);
    }
  }
  return [...requests.values()];
}

function requestCounts(trace, since) {
  const counts = {openchamberEvents: 0, events: 0, session: 0, form: 0, message: 0, settings: 0, notify: 0, documents: 0};
  for (const [at, event, , type, method, url] of trace) {
    if (at < since || event !== "Network.requestWillBeSent" || method !== "GET") continue;
    const path = new URL(url).pathname;
    if (path === "/api/openchamber/events") counts.openchamberEvents++;
    if (path === "/api/event") counts.events++;
    if (/^\/api\/session(?:\/[^/]+)?$/.test(path)) counts.session++;
    if (path.endsWith("/form")) counts.form++;
    if (path.endsWith("/message")) counts.message++;
    if (path === "/api/config/settings") counts.settings++;
    if (path === "/__lab/notify") counts.notify++;
    if (type === "Document") counts.documents++;
  }
  return counts;
}

function workerEvents(trace, since = 0) {
  const requests = new Map(trace.filter(([at, event, , , , url]) => at >= since &&
    event === "Network.requestWillBeSent" && /\/api\/(?:openchamber\/events|event)(?:\?|$)/.test(url))
    .map(([, , id, type, , url, initiator, frameId]) => {
      const endpoint = new URL(url);
      const stack = initiator?.stack?.callFrames?.slice(0, 6)
        .map(({url: source, functionName, lineNumber}) => [source, functionName, lineNumber]) ?? [];
      return [id, {path: endpoint.pathname, slot: JSON.stringify([endpoint.pathname + endpoint.search,
        type, initiator?.type, frameId, stack])}];
    }));
  return trace.filter(([, event, id]) => event === "Network.responseReceived" && requests.has(id))
    .map(([, , id, , status, , , , , fromServiceWorker]) => ({
      id, ...requests.get(id), status, fromServiceWorker,
    }));
}

(async () => {
  const tabs = [];
  const startup = [];
  try {
    const paths = mode === "--two" || mode === "--three-control"
      ? ["/stable", "/stable"] : ["/stable", "/stable", "/experimental"];
    const info = t => t.evaluate(`({origin:location.origin, session:new URL(location.href).searchParams.get('session'),
      form:!!document.querySelector('[data-testid="composer-live-form-toggle"]'), boot:!!window.__lab})`);
    const initial = [];
    let coldBackground = null;
    for (const path of paths) {
      const anchor = settings === "standard" && tabs.length === 1 ? tabs[0] : null;
      const current = await tab(path, anchor);
      tabs.push(current);
      if (anchor) {
        coldBackground = await wait(async () => {
          const state = await current.evaluate(`({hidden:document.visibilityState==="hidden", boot:!!window.__lab,
            loading:document.body?.innerText.includes("Loading")??false})`);
          return state?.hidden && state.boot && state;
        });
      }
      await current.call("Page.bringToFront");
      startup.push({path, coldBackground, afterFocus: await pageState(current)});
      initial.push(await wait(async () => {
        const value = await info(current);
        const needFormNow = settings !== "standard" || tabs.length > 2;
        return value?.session && value.boot && (!needFormNow || value.form) && value;
      }));
    }
    const [plain, dirty, experimental] = tabs;
    if (settings === "standard") {
      for (const [index, current] of [plain, dirty].entries()) {
        await current.call("Page.bringToFront");
        initial[index] = await wait(async () => {
          const value = await info(current);
          return value?.form && value;
        });
      }
    }
    assert.equal(initial[0].origin, initial[1].origin);
    if (experimental) assert.notEqual(initial[0].origin, initial[2].origin);
    await dirty.call("Page.bringToFront");
    const input = `document.querySelector('[data-testid="composer-live-form-q1"] textarea')`;
    const toggle = '[data-testid="composer-live-form-toggle"]';
    if (await dirty.evaluate(`document.querySelector(${JSON.stringify(toggle)}).getAttribute('aria-expanded')`) === "false") {
      await dirty.evaluate(`document.querySelector(${JSON.stringify(toggle)}).click()`);
    }
    const other = '[data-testid="composer-live-form-q1-other"]';
    if (!await dirty.evaluate(`!!document.querySelector(${JSON.stringify(other)})`)) {
      await dirty.evaluate(`document.querySelector('[data-testid="composer-live-form-step-0"]')?.click()`);
      await wait(async () => await dirty.evaluate(`!!document.querySelector('[data-testid="composer-live-form-q0-option-0"]')`));
      await dirty.evaluate(`document.querySelector('[data-testid="composer-live-form-q0-option-0"]')?.click()`);
      await dirty.evaluate(`document.querySelector('[data-testid="composer-live-form-step-1"]')?.click()`);
    }
    await wait(async () => await dirty.evaluate(`!!(${input}) || !!document.querySelector(${JSON.stringify(other)})`));
    if (!await dirty.evaluate(`!!(${input})`)) {
      await dirty.evaluate(`document.querySelector(${JSON.stringify(other)})?.click()`);
    }
    await wait(async () => await dirty.evaluate(`!!(${input})`));
    assert(await dirty.evaluate(`(()=>{const e=${input};if(!e)return false;e.focus();return document.activeElement===e})()`));
    const draft = "Private unfinished group note";
    await dirty.call("Input.insertText", {text: draft});
    const text = () => dirty.evaluate(`(()=>{const e=${input};return e&&(e.value??e.innerText)})()`);
    await wait(async () => (await text())?.includes(draft));
    if (mode === "--three-control") {
      const third = await tab("/stable", dirty);
      try {
        await third.call("Page.bringToFront");
        const thirdInfo = await wait(async () => {
          const value = await info(third);
          return value?.form && value;
        });
        assert.deepEqual(thirdInfo, initial[1]);
        const peers = [plain, dirty, third];
        const settle = Date.now();
        await new Promise(resolve => setTimeout(resolve, 105000));
        await dirty.call("Page.bringToFront");
        const samples = await Promise.all(peers.map(async t => ({
          startup: requestCounts(t.trace, 0), interval: requestCounts(t.trace, settle), page: await pageState(t),
          streams: workerEvents(t.trace),
        })));
        const preserved = (await text())?.includes(draft);
        fs.writeFileSync(`${evidence}.three-tabs.json`, JSON.stringify({
          durationMs: Date.now() - settle, startupOrigin: thirdInfo.origin, samples, preserved,
        }, null, 2));
        assert(preserved);
        for (const {interval, page, streams} of samples) {
          assert.equal(page.boot.generation, samples[0].page.boot.generation);
          assert.equal(interval.documents, 0);
          assert.equal(interval.openchamberEvents + interval.events, 0);
          assert(interval.notify > 0);
          for (const path of ["/api/event", "/api/openchamber/events"]) {
            const requests = streams.filter(stream => stream.path === path);
            assert.equal(requests.length, 2, `expected two subscriptions to ${path}`);
            assert(requests.every(stream => stream.status === 200 && stream.fromServiceWorker));
          }
        }
        const outage = Date.now();
        fs.writeFileSync(`${gate}.disconnect`, "disconnect\n");
        await wait(() => fs.existsSync(`${gate}.restored`));
        function matched(t, initial) {
          const pending = workerEvents(t.trace, outage).filter(stream => stream.status === 200 && stream.fromServiceWorker);
          return initial.map(stream => {
            const index = pending.findIndex(recovered => recovered.slot === stream.slot);
            return index < 0 ? null : pending.splice(index, 1)[0];
          });
        }
        await wait(() => peers.every((t, index) => matched(t, samples[index].streams).every(Boolean)));
        const recovered = await Promise.all(peers.map(async t => ({
          streams: workerEvents(t.trace, outage), generation: (await pageState(t)).boot.generation,
          reloads: requestCounts(t.trace, outage).documents,
        })));
        recovered.forEach((sample, index) => { sample.matched = matched(peers[index], samples[index].streams); });
        assert(recovered.every(sample => sample.generation === samples[0].page.boot.generation && sample.reloads === 0));
        assert.deepEqual(await info(dirty), initial[1]);
        assert((await text())?.includes(draft));
        fs.writeFileSync(`${evidence}.worker-recovery.json`, JSON.stringify({
          tabs: recovered, draftPreserved: true,
        }, null, 2));
        await dirty.call("Input.dispatchKeyEvent", {type: "keyDown", key: "Shift", code: "ShiftLeft"});
        await dirty.call("Input.dispatchKeyEvent", {type: "keyUp", key: "Shift", code: "ShiftLeft"});
      } catch (error) {
        const peers = [plain, dirty, third];
        const probes = await Promise.allSettled(peers.map(realmProbe));
        const snapshot = await Promise.all(peers.map(async t => ({trace: t.trace, page: await pageState(t)})));
        fs.writeFileSync(`${evidence}.three-tabs-failure.json`, JSON.stringify({error: error.message, probes, snapshot}, null, 2));
        throw error;
      } finally {
        await third.closePage();
        third.close();
      }
    }
    fs.writeFileSync(gate, "switch\n", {flag: "wx"});
    let background = null;
    if (settings === "standard") {
      // Leave the edited tab in front until its heartbeat is measured.
      await wait(() => fs.existsSync(`${gate}.published`));
      await plain.call("Page.bringToFront");
      const before = await wait(async () => {
        const visibility = await dirty.evaluate("document.visibilityState");
        return visibility === "hidden" && {visibility, value: await text()};
      });
      assert(before.value.includes(draft));
      await wait(async () => {
        const current = await info(plain);
        return current?.form && current.origin !== initial[0].origin;
      });
      await dirty.call("Page.bringToFront");
      const after = await wait(async () => {
        const current = await info(dirty);
        const visibility = await dirty.evaluate("document.visibilityState");
        return visibility === "visible" && current.form && {visibility, value: await text()};
      });
      assert(after.value.includes(draft));
      background = {before, after};
    }
    const latest = await wait(async () => {
      const current = await info(plain);
      const link = await dirty.evaluate(`document.querySelector('aside a[target="_blank"]')?.href`);
      return current?.session && current.boot && current.origin !== initial[0].origin && link && {current, link};
    });
    const retained = await info(dirty);
    assert.equal(retained.origin, initial[1].origin);
    assert.equal(retained.session, initial[1].session);
    assert((await text()).includes(draft));
    assert.equal(new URL(latest.link).origin, latest.current.origin);
    if (experimental) assert.deepEqual(await info(experimental), initial[2]);
    const boot = await Promise.all(tabs.map(t => t.evaluate("window.__lab")));
    assert(boot.every((value, i) => value?.session === (i === 0 ? latest.current.session : initial[i].session)));
    assert.notEqual(boot[0].run, boot[1].run);
    if (experimental) assert.notEqual(boot[0].run, boot[2].run);
    const start = Date.now();
    await new Promise(resolve => setTimeout(resolve, 32000));
    const subscriptions = [plain, dirty].map(t => t.trace.filter(([at, event, , , method, url]) =>
      at >= start && event === "Network.requestWillBeSent" && method === "GET" &&
      /\/api\/openchamber\/events(?:\?|$)/.test(url)).map(([at, , , , , url]) => ({offsetMs: at - start, url})));
    const reloads = [plain, dirty].map(t => t.trace.filter(([at, event, , type]) =>
      at >= start && event === "Network.requestWillBeSent" && type === "Document").length);
    const afterObservation = await Promise.all(tabs.map(t => t.evaluate("window.__lab")));
    const observation = {durationMs: Date.now() - start, subscriptions, reloads, afterObservation,
      draftPreserved: (await text())?.includes(draft)};
    fs.writeFileSync(`${evidence}.subscriptions.json`, JSON.stringify(observation, null, 2));
    assert.deepEqual(reloads, [0, 0]);
    assert.deepEqual(afterObservation, boot);
    assert(observation.draftPreserved);
    const traces = await Promise.all(tabs.map(async t => ({trace: t.trace, page: await pageState(t)})));
    fs.writeFileSync(evidence, JSON.stringify({initial, latest, retained, boot, coldBackground, background, traces,
      draftPreserved: true}, null, 2));
  } catch (error) {
    const diagnostics = await Promise.allSettled(tabs.map(async (t, index) => {
      const image = await t.call("Page.captureScreenshot", {format: "png"});
      fs.writeFileSync(`${evidence}.tab-${index}.png`, Buffer.from(image.data, "base64"));
      return {errors: t.diagnostic, trace: t.trace, page: await pageState(t)};
    }));
    fs.writeFileSync(`${evidence}.diagnostics.json`, JSON.stringify({error: error.message, startup, diagnostics}, null, 2));
    if (direct && tabs.length === 2) {
      const visibleStates = await Promise.all(tabs.map(pageState));
      const stalled = tabs[visibleStates.findIndex(state => !state.form)] ?? tabs.at(-1);
      const neighbor = tabs.find(t => t !== stalled);
      await stalled.call("Page.bringToFront");
      const stalledBeforeClose = await pageState(stalled);
      const before = tabs.map(t => openRequests(t.trace));
      const closedAt = Date.now();
      await neighbor.closePage();
      const resumedWithoutReload = await wait(() => stalled.evaluate(
        `!!document.querySelector('[data-testid="composer-live-form-toggle"]')`), 8000).catch(() => false);
      fs.writeFileSync(`${evidence}.connection-release.json`, JSON.stringify({
        before, stalledBeforeClose, closedAt, resumedWithoutReload, stalledTrace: stalled.trace,
        stalledPage: await pageState(stalled),
        formAndMessage: applicationRequests(stalled.trace),
      }, null, 2));
      await stalled.closePage();
      const comparisons = [];
      const cases = [
        {label: "proxy-alone", url: "/stable"},
        {label: "proxy-peer-with-events-blocked", url: "/stable", withPeer: true, blocked: ["*/api/openchamber/events*"]},
        {label: "direct-alone", url: direct},
        {label: "direct-peer", url: direct, withPeer: true},
      ];
      for (const {label, url, withPeer, blocked} of cases) {
        const peer = withPeer ? tabs.at(-1) : null;
        const t = await tab(url, peer, blocked);
        tabs.push(t);
        await t.call("Page.bringToFront");
        const form = await wait(() => t.evaluate(`!!document.querySelector('[data-testid="composer-live-form-toggle"]')`), 12000)
          .catch(() => false);
        comparisons.push({label, blocked, form, trace: t.trace, page: await pageState(t),
          peer: peer && {trace: peer.trace, page: await pageState(peer)}});
        if (peer) {
          await t.closePage();
          await peer.closePage();
        }
        fs.writeFileSync(`${evidence}.comparisons.json`, JSON.stringify(comparisons, null, 2));
      }
    }
    throw error;
  } finally {
    if (mode === "--three-control") await Promise.allSettled(tabs.map(t => t.closePage()));
    tabs.forEach(t => t.close());
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
