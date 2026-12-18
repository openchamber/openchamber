"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const { once } = require("node:events");
const { spawn, execFileSync } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const { createHash, randomBytes } = require("node:crypto");
const { browser } = require("./browser.cjs");

const scenario = process.env.NSH_DRIVE_CASE ?? "plain";
assert(["plain","paragraphs"].includes(scenario));
const output = `/sandbox/evidence/${scenario}`;
fs.mkdirSync(output,{recursive:true});
const site = "/replay/sealed/web/OpenChamber NSH Test";
const repo = "/sandbox/project";
const title = "NSH Drive streaming proof";
const sentences = ["Proof-alpha: partial text.", "Proof-beta: same message.", "Proof-gamma: finished."];
const pieces = scenario === "paragraphs" ? sentences.map(text=>text+"\n\n") :
  sentences.map((text,index)=>(index?" ":"")+text);
const receipt = { scenario, pieces, controls: [], events: [], snapshots: [] };
const save = () => fs.writeFileSync(`${output}/result.json`, redact(JSON.stringify(receipt, null, 2)) + "\n");
const children = [];
const srv = "http://127.0.0.1:4167";
const web = "http://127.0.0.1:4168";
let drive, gateway;
const abort = new AbortController();
const password = randomBytes(32).toString("hex");
const authorization = "Basic "+Buffer.from("opencode:"+password).toString("base64");
const redact = text => text.replaceAll(authorization.slice(6), "[redacted]").replaceAll(password, "[redacted]")
  .replace(/^server password .*$/gm, "server password [redacted]");
function verifySite() {
  const sha = data => createHash("sha256").update(data).digest("hex");
  const manifest = fs.readFileSync("/replay/web-files.sha256");
  const manifestDigest = sha(manifest);
  assert.equal(manifestDigest, "ab629b80a10086afbe0e496ee65cee15cc13fa2590423662a1f001f28af2f5f4");
  const entries = manifest.toString().trimEnd().split("\n");
  assert.equal(entries.length, 1476);
  for (const line of entries) {
    const [, hash, name] = /^([0-9a-f]{64})  \.\/(.+)$/.exec(line);
    const file = path.resolve(site, name);
    assert(file.startsWith(site + "/") && fs.lstatSync(file).isFile());
    assert.equal(sha(fs.readFileSync(file)), hash, name);
  }
  return {manifestDigest, files:entries.length};
}

async function wait(fn, label, ms = 25000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const result = await fn();
    if (result) return result;
    await delay(80);
  }
  throw Error(`timeout: ${label}`);
}
function launch(name, binary, args, env) {
  const stdout = fs.openSync(`/tmp/${name}.out`, "w");
  const stderr = fs.openSync(`/tmp/${name}.err`, "w");
  const proc = spawn(binary, args, { cwd: repo, env: {...process.env, ...env}, stdio: ["ignore", stdout, stderr] });
  fs.closeSync(stdout);
  fs.closeSync(stderr);
  children.push(proc);
  return proc;
}
const get = file => fs.readFileSync(`${output}/${file}`, "utf8");
async function api(url, route, body) {
  const headers = {"x-opencode-directory": encodeURIComponent(repo), "content-type": "application/json"};
  if (url === srv) headers.authorization = authorization;
  const response = await fetch(url + route, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  const value = await response.json();
  assert(response.ok, JSON.stringify({route, status:response.status, value}));
  return value.data ?? value;
}
async function monitorEvents() {
  const response = await fetch(srv + "/api/event", {signal: abort.signal, headers:{authorization}});
  assert(response.ok);
  (async () => {
    let buffer = "";
    for await (const data of response.body.pipeThrough(new TextDecoderStream())) {
      buffer += data;
      let end;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        for (const line of frame.split("\n")) {
          if (!line.startsWith("data:")) continue;
          const event = JSON.parse(line.slice(5));
          if (event.type === "server.connected" || event.type?.startsWith("session.text.") ||
              event.type?.startsWith("session.step.")) receipt.events.push({at: Date.now(), ...event});
        }
      }
    }
  })().catch(error => { if (!abort.signal.aborted) receipt.eventError = String(error); });
}
async function controller(endpoint) {
  drive = new WebSocket(endpoint);
  await once(drive, "open");
  const requests = [], pending = new Map();
  let next = 0;
  drive.onmessage = ({data}) => {
    const value = JSON.parse(data);
    if (value.method === "llm.request") requests.push(value.params);
    else if (value.id !== undefined) pending.get(value.id)?.(value);
  };
  const call = (method, params) => new Promise((resolve, reject) => {
    const id = ++next;
    const timer = setTimeout(() => {pending.delete(id); reject(Error(method));}, 8000);
    pending.set(id, value => {
      clearTimeout(timer); pending.delete(id);
      if (value.error) reject(Error(JSON.stringify(value.error))); else resolve(value.result);
    });
    drive.send(JSON.stringify({jsonrpc:"2.0", id, method, params}));
  });
  receipt.handshake = await call("simulation.handshake", {
    client:{name:"nsh-drive-proof",version:"1"},expectedRole:"backend",offeredVersions:[1],
    requiredCapabilities:["llm.attach","llm.chunk","llm.finish"],optionalCapabilities:[],
  });
  await call("llm.attach");
  return {requests, call};
}
function serveSite() {
  const mime = {".html":"text/html; charset=utf-8",".js":"text/javascript",".css":"text/css",
    ".json":"application/json",".wasm":"application/wasm",".woff2":"font/woff2",".svg":"image/svg+xml"};
  return http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (/^\/(?:api|auth|health)(?:\/|$)/.test(url.pathname)) {
      const upstream = http.request(web + req.url, {method:req.method,headers:req.headers}, answer => {
        fs.appendFileSync(`${output}/browser-http.jsonl`,JSON.stringify({at:Date.now(),path:req.url,
          status:answer.statusCode,type:answer.headers["content-type"]})+"\n");
        if (answer.headers["content-type"]?.includes("text/event-stream")) {
          answer.on("data", chunk => fs.appendFileSync(`${output}/browser-sse.jsonl`,JSON.stringify({
            at:Date.now(),path:req.url,data:String(chunk),
          })+"\n"));
        }
        res.writeHead(answer.statusCode, answer.headers);
        answer.pipe(res);
      });
      res.on("close", () => upstream.destroy());
      upstream.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      req.pipe(upstream);
      return;
    }
    const file = path.resolve(site, "." + (url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname)));
    if (!file.startsWith(site + "/") || !fs.statSync(file, {throwIfNoEntry:false})?.isFile()) return res.writeHead(404).end();
    res.writeHead(200, {"Content-Type":mime[path.extname(file)] || "application/octet-stream"});
    fs.createReadStream(file).pipe(res);
  });
}

async function main() {
  for (const file of ["browser-http.jsonl","browser-sse.jsonl","page-errors.txt","cdp-network.jsonl"]) fs.rmSync(`${output}/${file}`,{force:true});
  assert.deepEqual(Object.keys(os.networkInterfaces()), ["lo"]);
  receipt.network = Object.keys(os.networkInterfaces());
  receipt.build = verifySite();
  receipt.version = execFileSync("/sandbox/bin/opencode", ["--version"], {encoding:"utf8"}).trim();
  assert.equal(receipt.version, "opencode v2.6.0");
  fs.mkdirSync(repo,{recursive:true});
  fs.mkdirSync("/sandbox/drive",{recursive:true});
  fs.mkdirSync("/sandbox/config",{recursive:true});
  fs.writeFileSync("/sandbox/drive/server.json", JSON.stringify({
    endpoints:{ui:"ws://127.0.0.1:0",backend:"ws://127.0.0.1:0"},
  }));
  fs.writeFileSync("/sandbox/config/opencode.jsonc", JSON.stringify({
    model:"simulation/gpt-sim-model", snapshots:false, experimental:{full_codemode:false},
    providers:{simulation:{name:"Simulation",package:"aisdk:@ai-sdk/openai-compatible",
      // Drive 2.6.0 intercepts this provider route. The namespace has loopback only.
      settings:{baseURL:"https://api.openai.com/v1"},request:{body:{apiKey:"sim-key"}},
      models:{"gpt-sim-model":{name:"Simulated Model",capabilities:{tools:true,input:["text"],output:["text"]},
        limit:{context:128000,output:16000}}}}},
  },null,2));
  const oc = launch("opencode", "/sandbox/bin/opencode", ["serve","--hostname","127.0.0.1","--port","4167"], {
    OPENCODE_SIMULATE:"1",OPENCODE_DRIVE:"server",DRIVE_REGISTRY_DIR:"/sandbox/drive",
    OPENCODE_CONFIG_DIR:"/sandbox/config",OPENCODE_DB:":memory:",OPENCODE_DISABLE_AUTOUPDATE:"1",
    OPENCODE_PASSWORD:password,OPENCODE_SERVER_PASSWORD:password,
  });
  const endpoint = await wait(() => {
    assert.equal(oc.exitCode, null, "OpenCode stopped before Drive was ready");
    return /opencode drive backend websocket: (ws:\/\/\S+)/.exec(fs.readFileSync("/tmp/opencode.err","utf8"))?.[1];
  }, "Drive backend endpoint");
  const sim = await controller(endpoint);
  const probe = async (origin, route, headers={}) => {
    try {
      const response=await fetch(origin+route,{headers,signal:AbortSignal.timeout(3000)});
      receipt.readiness = {...receipt.readiness,[origin+route]:{status:response.status,body:(await response.text()).slice(0,400)}};
      return response.ok;
    } catch (error) {
      receipt.readiness = {...receipt.readiness,[origin+route]:{error:String(error),cause:String(error.cause)}};
      return false;
    }
  };
  await wait(() => probe(srv,"/api/session",{authorization}), "OpenCode session API");
  const chamber = launch("openchamber", "/usr/bin/node", ["/app/packages/web/server/index.js","--port","4168"], {
    OPENCHAMBER_HOST:"127.0.0.1",OPENCHAMBER_RELAY_HOST:"off",OPENCODE_HOST:srv,
    OPENCODE_SKIP_START:"true",OPENCHAMBER_DATA_DIR:"/sandbox/oc",OPENCODE_DISABLE_AUTOUPDATE:"1",
    OPENCODE_PASSWORD:password,OPENCODE_SERVER_PASSWORD:password,
  });
  await wait(() => {
    assert.equal(chamber.exitCode, null, "OpenChamber stopped before readiness");
    return probe(web,"/api/session");
  }, "OpenChamber health");
  gateway = serveSite().listen(0, "127.0.0.1");
  await once(gateway, "listening");
  const origin = `http://127.0.0.1:${gateway.address().port}`;
  const session = await api(srv, "/api/session", {title});
  assert(session.id);
  receipt.session = session.id;
  await monitorEvents();
  await browser(output, async ({send,evaluate,until,errors}) => {
    await send("Network.enable");
    receipt.browserErrors = errors;
    const conn = JSON.stringify({server:origin,project:repo,token:""});
    await send("Page.addScriptToEvaluateOnNewDocument", {source:`if(location.origin===${JSON.stringify(origin)}&&top===window){
      for (const id of ["dev.openchamber.nsh.testbuild","openchamber.nsh.testbuild"])
        localStorage.setItem("nsh:"+id+":openchamber.nsh.testbuild.connection",${JSON.stringify(conn)});
    }`});
    await send("Page.navigate",{url:origin+"/?session="+session.id});
    try {
      await until(`document.body?.innerText.includes(${JSON.stringify(title)}) ||
        !!document.querySelector('[data-testid="composer-input"] [contenteditable]')`, 30000);
      await wait(() => fs.existsSync(`${output}/browser-sse.jsonl`) &&
        (get("browser-sse.jsonl").match(/server\.connected/g)||[]).length>=2 &&
        get("browser-http.jsonl").includes(`/api/session/${session.id}/message?limit=100`),
      "both NSH streams and initial transcript ready");
      await delay(500);
      async function click(selector) {
        const point=await until(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});
          const r=el?.getBoundingClientRect();return r?.width&&{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
        for(const type of ["mousePressed","mouseReleased"]) {
          await send("Input.dispatchMouseEvent",{type,...point,button:"left",clickCount:1});
        }
      }
      await click('[data-testid="composer-input"] [contenteditable]');
      await send("Input.insertText",{text:"Run the synthetic streaming proof."});
      await click('[aria-label="Send message"]');
      const invocation = await wait(() => sim.requests.find(x => x.body?.tools?.length), "scripted model invocation");
      receipt.invocation = {id:invocation.id, url:invocation.url};
      const snapshot = async (label, index, seen) => {
        const prefix = sentences.slice(0,index).join(" ");
        const next = sentences[index]?.split(":")[0];
        const state = await until(`(()=>{
          const root=document.querySelector('[data-testid="transcript"]');
          const text=root?.innerText.replace(/\\s+/g," ").trim();
          if(!text?.includes(${JSON.stringify(prefix)}) || ${next ? `text.includes(${JSON.stringify(next)})` : "false"}) return false;
          const match=[...root.querySelectorAll("*")].find(el=>el.innerText?.replace(/\\s+/g," ").trim()===${JSON.stringify(prefix)});
          return {text, count:text.split(${JSON.stringify(sentences[0])}).length-1,
            part:match?.closest("[data-message-id],[data-part-id],[data-testid]")?.outerHTML.slice(0,300)};
        })()`, 15000);
        assert.equal(state.count, 1);
        receipt.snapshots.push({label, at:Date.now(), ...state, ...seen});
        fs.writeFileSync(`${output}/${label}.png`,Buffer.from((await send("Page.captureScreenshot",{format:"png"})).data,"base64"));
        save();
      };
      let wirePart;
      for (const [index,text] of pieces.entries()) {
        receipt.controls.push({at: Date.now(), method:"llm.chunk", text});
        await sim.call("llm.chunk",{id:invocation.id,items:[{type:"textDelta",text}]});
        const matching = await wait(() => receipt.events.find(e=>e.type==="session.text.delta" &&
          e.data?.sessionID===session.id && e.data.delta===text), `wire delta ${index+1}`);
        const {assistantMessageID,ordinal} = matching.data;
        const currentPart = {assistantMessageID,ordinal};
        if (wirePart) assert.deepEqual(currentPart,wirePart);
        else wirePart = currentPart;
        try {
          await snapshot(`piece-${index+1}`, index+1, {partIdentity:currentPart});
        } catch (error) {
          const text=await evaluate(`document.querySelector('[data-testid="transcript"]')?.innerText`);
          (receipt.missingSnapshots??=[]).push({index, message:error.message, at:Date.now(), text});
          fs.writeFileSync(`${output}/missing-${index+1}.png`,Buffer.from(
            (await send("Page.captureScreenshot",{format:"png"})).data,"base64"));
          save();
        }
        if (index<2) await delay(1200);
      }
      receipt.controls.push({at:Date.now(),method:"llm.finish"});
      await sim.call("llm.finish",{id:invocation.id,reason:"stop"});
      const normalized = value => value?.replace(/\s+/g," ").trim();
      await wait(() => receipt.events.find(e => e.type==="session.text.ended" &&
        normalized(e.data?.text)===sentences.join(" ")),"text.ended");
      await snapshot("finished",3,{});
      const events = receipt.events.filter(e=>e.type==="session.text.delta" && e.data?.sessionID===session.id);
      assert.deepEqual(events.map(e=>e.data.delta),pieces);
      const [{data:{assistantMessageID,ordinal}}] = events;
      assert(events.every(e=>e.data.assistantMessageID===assistantMessageID&&e.data.ordinal===ordinal));
      assert(receipt.events.some(e=>e.type==="session.text.ended"&&e.data.assistantMessageID===assistantMessageID&&
        e.data.ordinal===ordinal&&normalized(e.data.text)===sentences.join(" ")));
      const messages = await api(srv, `/api/session/${session.id}/message`);
      const assistant = messages.filter(m=>m.type==="assistant"||m.info?.type==="assistant");
      assert.equal(assistant.length,1,JSON.stringify(messages));
      receipt.messages = messages;
      receipt.part = {assistantMessageID,ordinal};
      assert.equal(receipt.missingSnapshots?.length ?? 0, 0, "NSH did not render all pre-finish fragments");
      receipt.passed = true;
    } finally {
      receipt.finalPage = await evaluate("document.body?.innerText.slice(0,1500)").catch(()=>null);
      const shot=await send("Page.captureScreenshot",{format:"png"}).catch(()=>null);
      if (shot) fs.writeFileSync(`${output}/last-page.png`,Buffer.from(shot.data,"base64"));
      save();
    }
  });
}

main().catch(error => {
  receipt.error = error.stack;
  console.error(redact(String(error)));
  process.exitCode = 1;
}).finally(async () => {
  drive?.close();
  abort.abort();
  gateway?.closeAllConnections();
  gateway?.close();
  for(const proc of children.reverse()){
    if(proc.exitCode!==null||proc.signalCode!==null)continue;
    const exited = once(proc,"exit");
    proc.kill("SIGTERM");
    const killer=setTimeout(()=>proc.kill("SIGKILL"),4000);
    await exited;
    clearTimeout(killer);
  }
  save();
});
