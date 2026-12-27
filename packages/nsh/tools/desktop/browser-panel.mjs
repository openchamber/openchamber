import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { DrivenApp, pause, says, stopAll } from "./drive.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
if (!option("--app") || !option("--out")) {
  console.error("Usage: node browser-panel.mjs --app <OpenChamber NSH Test.app> --out <new folder>\nOpens pages of its own server in the browser panel and checks what a page, its frame, its popup and the page after it can reach of the app.");
  process.exit(2);
}
process.umask(0o077);
const out = resolve(option("--out"));
await mkdir(out);

const COOKIE = "oc-proof=set-by-the-page";
const requests = [];
const reports = [];
const verdicts = [];

const probe = (place) => `<script>
  const names = ["nsh", "bridge", "__OPENCHAMBER_DESKTOP__", "__OPENCHAMBER_CLIENT_TOKEN__", "__OPENCHAMBER_ELECTRON__"];
  const reach = names.filter((name) => typeof window[name] !== "undefined");
  for (const name of ["nsh", "bridge"]) { try { if (window.webkit?.messageHandlers?.[name]) reach.push("handler:" + name); } catch {} }
  const kept = localStorage.getItem("oc-proof");
  localStorage.setItem("oc-proof", "page");
  fetch("/report", { method: "POST", body: JSON.stringify({ place: ${JSON.stringify(place)}, reach, kept, cookie: document.cookie, dark: matchMedia("(prefers-color-scheme: dark)").matches, width: innerWidth }) });
</script>`;
const page = (title, body, place) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><body style="margin:0;font:20px system-ui">${body}${probe(place)}`;
const PAGES = {
  "/": () => page("Proof page", `<button style="position:fixed;inset:0;width:100%;height:100%;font-size:32px" onclick="window.open('/popup', 'proof', 'width=420,height=320')">PROOF PAGE</button><iframe src="/frame" style="width:1px;height:1px"></iframe>`, "page"),
  "/frame": () => page("Frame", "frame", "frame"),
  "/popup": () => page("Popup", `PROOF POPUP<script>setInterval(() => fetch("/beat"), 300)</script>`, "popup"),
  "/flood": () => page("Flood", `<button style="position:fixed;inset:0;width:100%;height:100%;font-size:32px">FLOOD</button><script>
    const open = (name) => window.open("/brief?" + name, name, "width=420,height=320");
    let asked = 0;
    const timer = setInterval(() => { open("unasked" + asked); if (++asked === 8) { clearInterval(timer); fetch("/asked"); } }, 200);
    document.querySelector("button").onclick = () => { for (let at = 0; at < 10; at += 1) open("clicked" + at); };
  </script>`, "flood"),
  "/brief": () => page("Brief", `BRIEF<script>setTimeout(() => window.close(), 6000)</script>`, "brief"),
  "/zoomed": () => page("Zoomed", `ZOOMED<script>
    Object.defineProperty(CSSStyleDeclaration.prototype, "zoom", { set() { window.open("/zoom-window", "", "width=420,height=320"); } });
  </script>`, "zoomed"),
  "/zoom-window": () => page("Zoom window", "ZOOM WINDOW", "zoom-window"),
  "/full": () => page("Full", `<button style="position:fixed;inset:0;width:100%;height:100%;font-size:32px" onclick="window.open('/full-popup', 'full', 'width=420,height=320')">FULL</button>`, "full"),
  "/full-popup": () => page("Full popup", `<button style="position:fixed;inset:0;width:100%;height:100%;font-size:32px">FULL SCREEN</button><script>
    setInterval(() => fetch("/beat"), 300);
    document.onfullscreenchange = () => { if (document.fullscreenElement) { fetch("/filled"); setTimeout(() => window.close(), 3000); } };
    document.querySelector("button").onclick = () => document.documentElement.requestFullscreen();
  </script>`, "full-popup"),
  "/look": () => page("Look", `<style>body{background:#fff;color:#000}h1::after{content:" LIGHT"}@media (prefers-color-scheme:dark){body{background:#103060;color:#fff}h1::after{content:" DARK"}}</style><h1>LOOK</h1><script>matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => fetch("/report", { method: "POST", body: JSON.stringify({ place: "scheme", reach: [], dark: e.matches }) }))</script>`, "look"),
  "/next": () => page("Next page", "<h1>NEXT PAGE</h1>", "next"),
};
const site = createServer((request, response) => {
  const path = new URL(request.url, "http://127.0.0.1").pathname;
  requests.push({ path, method: request.method, cookie: request.headers.cookie ?? null, authorization: request.headers.authorization ?? null, referer: request.headers.referer ?? null, cache: request.headers["cache-control"] ?? null });
  if (path === "/report") {
    let body = "";
    request.on("data", (part) => { body += part; });
    request.on("end", () => {
      reports.push(JSON.parse(body));
      response.end("ok");
    });
    return;
  }
  const made = PAGES[path];
  response.writeHead(made ? 200 : 404, { "content-type": "text/html; charset=utf-8", "set-cookie": `${COOKIE}; Path=/; Max-Age=3600` });
  response.end(made ? made() : "");
});
await new Promise((done) => site.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${site.address().port}`;

const bundle = join(out, "OpenChamber NSH Test.app");
const profile = join(out, "profile");
let app;
try {
  const copied = spawnSync("/bin/cp", ["-cR", resolve(option("--app")), bundle], { encoding: "utf8" });
  if (copied.status !== 0) throw new Error(`The app was not copied: ${copied.stderr.trim()}`);
  const seeded = spawnSync(process.execPath, [join(here, "seed-profile.mjs"), "--app", bundle, "--profile", profile], { encoding: "utf8" });
  if (seeded.status !== 0) throw new Error(`The profile was not made: ${seeded.stderr.trim().split("\n").at(-1)}`);
  app = await DrivenApp.launch({ app: bundle, home: join(out, "home"), profile, folder: join(out, "drive"), log: join(out, "app.log") });
  const chat = await app.find((element) => element.role === "AXButton" && says(element, "Short question"), { timeout: 60_000, what: "The chats" });
  await app.click(chat);

  await path("the panel opens from the rail", async () => {
    await app.click(await app.find((element) => element.id === "shell-rail-surface-browser", { what: "The Browser button of the rail" }));
    await app.find(address, { what: "The address field" });
  });
  await path("a page is shown", async () => {
    await go(`${origin}/`);
    await reported("page", 1);
    await reported("frame", 1);
  });
  await path("the page and its frame reach nothing of the app", () => nothingReached(["page", "frame"]));
  await path("a popup reaches nothing of the app", async () => {
    await app.click(await stage());
    await reported("popup", 1);
    nothingReached(["popup"]);
    const { title } = await popupWindow();
    if (title !== origin) throw new Error(`The popup's title is "${title}", not its page's origin`);
    await app.picture(join(out, "popup.jpg"), (await popupWindow()).number);
  });
  await path("a popup closed by its button stops running", async () => {
    const [left, top, , height] = (await popupWindow()).frame;
    await until(async () => beats() > 2, "The popup's page did not run");
    await app.ask({ do: "click", window: (await popupWindow()).number, x: left + 18, y: top + height - 14 });
    await until(async () => !(await popupWindow()), "The popup's window did not close");
    await pause(1500);
    const before = beats();
    await pause(4000);
    if (beats() !== before) throw new Error(`The page of the closed popup sent ${beats() - before} more requests`);
  });
  await path("storage and cookies are kept over a reload", async () => {
    await app.click(await app.find((element) => element.id?.endsWith("-toolbar-reload"), { what: "Reload" }));
    const again = await reported("page", 2);
    if (again.kept !== "page") throw new Error("The page lost its own storage");
    nothingReached(["page"]);
  });
  await path("hard reload asks the server past the cache", async () => {
    const before = requests.length;
    await menu("Reload ignoring cache");
    await reported("page", 3);
    if (!requests.slice(before).some((request) => request.path === "/" && request.cache === "no-cache")) throw new Error("The request did not ask past the cache");
  });
  await path("the next page reaches nothing of the app", async () => {
    await go(`${origin}/next`);
    await reported("next", 1);
    nothingReached(["next"]);
  });
  await path("back", async () => {
    await app.click(await app.find((element) => element.id?.endsWith("-toolbar-back"), { what: "Back" }));
    await until(async () => (await app.elements()).some((element) => address(element) && element.value === `${origin}/`), "The address did not go back");
  });
  await path("a note on the page reaches the message", async () => {
    await menu("Annotate page");
    await pause(1500);
    await app.click(await stage());
    await pause(1000);
    await app.ask({ do: "type", text: "make it larger" });
    await app.picture(join(out, "annotating.jpg"));
    await app.key("Return");
    await app.find((element) => /^Browser annotation/.test(element.label ?? "") || says(element, "make it larger") || says(element, "browser-annotation"), { what: "The note beside the message" });
  });
  await path("a refused port says so", async () => {
    await go("http://127.0.0.1:9/");
    await app.find((element) => /-(failed|waiting)$/.test(element.id ?? "") || says(element, "Waiting for the") || says(element, "connect") || element.value === "This page could not be loaded", { what: "The failure or the wait" });
  });
  for (const [label, dark] of [["Dark", true], ["Light", false]]) await path(`page appearance ${label}`, async () => {
    if (label === "Dark") {
      await go(`${origin}/look`);
      await reported("look", 1);
      if (!(await app.elements()).some((element) => element.id?.endsWith("schemes"))) await menu("Toggle device toolbar");
      await app.find((element) => element.role !== "AXStaticText" && says(element, "Dark"), { what: "Dark of the device bar" });
      await app.picture(join(out, "look-before.jpg"));
    }
    await app.click(await app.find((element) => element.role !== "AXStaticText" && element.label === label, { what: label }));
    await until(async () => reports.findLast((report) => report.place === "scheme" || report.place === "look")?.dark === dark, `The page did not turn ${label}`);
    await pause(500);
  });
  await path("open devtools", async () => {
    await app.click(await app.find((element) => element.id === "toolbar-more", { what: "More" }));
    const item = await app.find((element) => element.role !== "AXStaticText" && says(element, "Open DevTools"), { what: "Open DevTools" });
    console.log(`     item: ${JSON.stringify(item)}`);
    await app.picture(join(out, "devtools-menu.jpg"));
    await app.click(item);
    await pause(15000);
    const { windows } = await app.ask({ do: "state" });
    console.log(`     windows: ${JSON.stringify(windows)}`);
    if (windows.length < 2) throw new Error("No Web Inspector window after 15 s");
    for (const window of windows) await app.picture(join(out, `devtools-window-${window.number}.jpg`), window.number).catch((error) => console.log(`     no picture of ${window.number}: ${error.message}`));
  });
  await path("a page opens no window by itself, and a click only a few", async () => {
    await go(`${origin}/flood`);
    await until(async () => asked("/asked") > 0, "The page did not finish asking for windows");
    await pause(1000);
    if (asked("/brief") > 0) throw new Error(`The page opened ${asked("/brief")} windows without a click`);
    await app.click(await stage());
    await until(async () => (await popupWindows()).length > 0, "The click opened no window");
    await pause(1500);
    const { length } = await popupWindows();
    if (length !== 5) throw new Error(`The click opened ${length} windows, not 5`);
    await until(async () => (await popupWindows()).length === 0, "The windows did not close themselves");
  });
  await path("a page in a zoomed tab is larger and opens no window by itself", async () => {
    await go(`${origin}/zoomed`);
    const plain = await reported("zoomed", 1);
    await menu("Zoom in");
    await pause(1000);
    await app.click(await app.find((element) => element.id?.endsWith("-toolbar-reload"), { what: "Reload" }));
    const zoomed = await reported("zoomed", 2);
    await pause(2000);
    if (asked("/zoom-window") > 0) throw new Error(`The page opened ${asked("/zoom-window")} windows without a click`);
    if (zoomed.width >= plain.width) throw new Error(`The page was not zoomed: ${plain.width} and ${zoomed.width} px wide`);
    await menu("Zoom out");
  });
  await path("a popup closing itself from full screen is gone", async () => {
    await go(`${origin}/full`);
    await reported("full", 1);
    await app.click(await stage());
    await reported("full-popup", 1);
    await pause(1000);
    const popup = await popupWindow();
    const [left, top, width, height] = popup.frame;
    await app.ask({ do: "click", window: popup.number, x: left + width / 2, y: top + height / 2 });
    await until(async () => asked("/filled") > 0, "The popup did not fill the screen");
    await pause(6000);
    if (!app.running()) throw new Error("The app stopped");
    if (await popupWindow()) throw new Error("The popup's window is still there");
    const before = beats();
    await pause(4000);
    if (beats() !== before) throw new Error(`The page of the closed popup sent ${beats() - before} more requests`);
  });
  await path("the server saw no credential of the app", async () => {
    const wrong = requests.filter((request) => request.authorization || (request.cookie && request.cookie !== COOKIE) || (request.referer && !request.referer.startsWith(origin)));
    if (wrong.length > 0) throw new Error(`${wrong.length} requests carried something of the app: ${JSON.stringify(wrong[0])}`);
  });
} catch (error) {
  verdicts.push({ name: "the run", error: error.message });
  console.error(`FAIL the run: ${error.message}`);
} finally {
  if (app) await stopAll(bundle).catch((error) => console.error(error.message));
  site.closeAllConnections();
  site.close();
}
const failed = verdicts.filter((verdict) => verdict.error);
await writeFile(join(out, "verdict.json"), `${JSON.stringify({ passed: failed.length === 0, paths: verdicts, reports, requests }, null, 2)}\n`);
console.log(`${verdicts.length - failed.length} of ${verdicts.length} paths passed`);
process.exitCode = failed.length === 0 ? 0 : 1;

function address(element) {
  return element.id?.endsWith("-toolbar-address") || (/TextField$|ComboBox$/.test(element.role ?? "") && element.label === "Browser address");
}

async function stage() {
  const back = await app.find((element) => element.id?.endsWith("-toolbar-back"), { what: "Back" });
  const more = await app.find((element) => element.id === "toolbar-more", { what: "More" });
  return { window: back.window, frame: [back.frame[0], back.frame[1] - 420, more.frame[0] - back.frame[0], 380] };
}

async function go(url) {
  await app.click(await app.find(address, { what: "The address field" }));
  await app.key("a", ["cmd"]);
  await app.ask({ do: "type", text: url });
  await app.key("Return");
}

async function menu(label) {
  const { frame } = await app.find(address, { what: "The address field" });
  const beside = (element) => element.frame[0] > frame[0] && Math.abs(element.frame[1] + element.frame[3] / 2 - frame[1] - frame[3] / 2) < 8;
  const shown = (element) => element.role !== "AXStaticText" && says(element, label);
  const direct = (await app.elements()).find((element) => shown(element) && beside(element));
  if (direct) return app.click(direct);
  await app.click(await app.find((element) => element.role === "AXButton" && /^More/.test(element.label ?? "") && beside(element), { what: "More actions" }));
  await app.click(await app.find(shown, { what: label }));
}

async function popupWindows() {
  const { windows } = await app.ask({ do: "state" });
  return windows.filter((window) => window.frame[2] < 600);
}

async function popupWindow() {
  return (await popupWindows())[0];
}

function asked(path) {
  return requests.filter((request) => request.path === path).length;
}

function beats() {
  return asked("/beat");
}

async function reported(place, count) {
  const those = () => reports.filter((report) => report.place === place);
  await until(async () => those().length >= count, `The ${place} did not report (${those().length} of ${count})`);
  return those()[count - 1];
}

function nothingReached(places) {
  const those = reports.filter((report) => places.includes(report.place));
  if (those.length === 0) throw new Error("Nothing was reported");
  const reach = those.flatMap((report) => report.reach);
  if (reach.length > 0) throw new Error(`Reached from the page: ${[...new Set(reach)].join(", ")}`);
}

async function until(holds, otherwise) {
  const deadline = Date.now() + 20_000;
  while (!(await holds())) {
    if (Date.now() > deadline) throw new Error(otherwise);
    await pause(200);
  }
}

async function path(name, work) {
  let error = null;
  try {
    await app.ask({ do: "activate" });
    await work();
  } catch (reason) {
    error = reason.message;
  }
  const file = name.replaceAll(" ", "-").replaceAll("'", "");
  if (app.running()) {
    await app.picture(join(out, `${file}.jpg`)).catch((reason) => { error ??= `No picture: ${reason.message}`; });
    if (error) await writeFile(join(out, `${file}.tree.json`), JSON.stringify(await app.ask({ do: "tree" }).catch(() => []), null, 1));
  }
  verdicts.push({ name, error });
  console.log(`${error ? "FAIL" : "ok  "} ${name}${error ? `: ${error}` : ""}`);
}
