export const holder = (id) => new RegExp(`(<script[^>]* id="${id}"[^>]*>)([\\s\\S]*?)(</script>)`);
const EARLY = /<link rel="(?:modulepreload|preload)" data-start[^>]*>\n/g;
const SHADER = "nsh_feature_shader";

const addressOf = (path, from = "") => new URL(path, `http://page/${from}`).pathname.slice(1);
const importsOf = (code) => [...code.matchAll(/(?:from|import)\s*"(\.[^"]+\.js)"/g)].map((match) => match[1]);

export function listStart(app, roots, read) {
  const names = new Map(Object.entries(app.chunks).map(([name, url]) => [addressOf(url), name]));
  const files = new Set(), pending = [app.code, ...roots.map((root) => app.chunks[root]).filter(Boolean)].map((url) => addressOf(url));
  while (pending.length) {
    const file = pending.pop();
    if (files.has(file)) continue;
    files.add(file);
    for (const path of importsOf(read(file))) {
      pending.push(addressOf(path, file));
    }
  }
  const sides = new Set(), add = (id) => {
    const side = app.sides?.[id];
    if (!side || sides.has(side.url)) return;
    sides.add(side.url);
    side.needs?.forEach(add);
  };
  app.entrySides?.forEach(add);
  for (const file of files) app.chunkSides?.[names.get(file)]?.forEach(add);
  return { files: [...files], sides: [...sides] };
}

function dropShader(app) {
  if (app.nativeExports?.nsh?.some((name) => /shader|^Screen(Effect|Transition)$/i.test(name)) ?? true) return;
  for (const [chunk, sides] of Object.entries(app.chunkSides ?? {})) app.chunkSides[chunk] = sides.filter((side) => side !== SHADER);
}

export function requestStart(html, { roots, read, host }) {
  const manifest = html.match(holder("nsh-app")), requests = html.match(holder("nsh-fetch"));
  if (!manifest || !requests) throw new Error("The page has no NSH manifest or no list of early requests");
  const app = JSON.parse(manifest[2]);
  dropShader(app);
  const { files, sides } = listStart(app, roots, read);
  const ofEngine = new Set(Object.values(app.sides ?? {}).map((side) => side.url));
  const early = [...JSON.parse(requests[2]).filter((url) => !ofEngine.has(url) && !files.includes(addressOf(url))), ...sides];
  const put = (value) => (_, open, __, close) => open + JSON.stringify(value).replaceAll("<", "\\u003c") + close;
  const links = [
    ...host.page.map((file) => `<link rel="modulepreload" data-start href="${file}">\n`),
    ...host.app.map((file) => `<link rel="preload" data-start as="script" crossorigin fetchpriority="low" href="${file}">\n`),
    ...[...host.modules, ...files].map((file) => `<link rel="preload" data-start data-app-module as="script" crossorigin fetchpriority="low" href="${file}">\n`),
  ].join("");
  return html.replace(EARLY, "").replace(holder("nsh-app"), put(app)).replace(holder("nsh-fetch"), put(early)).replace("</head>", () => `${links}</head>`);
}
