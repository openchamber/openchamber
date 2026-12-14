import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { OpenChamberProjectAction } from "@/lib/openchamberConfig";
import { runtimeFetch } from "@/lib/runtime-fetch";

const scriptPatterns = [/^dev(:.*)?$/i, /^start$/i, /^start:(dev|preview|serve)(:.*)?$/i, /^preview(:.*)?$/i, /^serve(:.*)?$/i, /^develop(:.*)?$/i];
const devActionName = /^(?:(?:dev(?:elopment)?|preview|serve)(?: server)?|(?:start|run)\s+(?:dev(?:elopment)?\s+)?(?:server|preview))(?:\s+\([^)]+\))?$/i;
const scriptCommand = /^(?:cd\s+(?:"[^"]+"|'[^']+'|[^\s;&|]+)\s*&&\s*)?(?:npm|yarn|pnpm|bun)\s+(?:run\s+)?(?:--shell=bun\s+)?([^\s;&|]+)(?:\s|$)/i;
const packageManagers = [
  { name: "bun", command: "bun run --shell=bun", files: ["bun.lock", "bun.lockb"] },
  { name: "pnpm", command: "pnpm", files: ["pnpm-lock.yaml"] },
  { name: "yarn", command: "yarn", files: ["yarn.lock"] },
  { name: "npm", command: "npm run", files: ["package-lock.json"] },
];

async function readOptionalFile(directory: string, file: string): Promise<string | null> {
  const path = `${directory}/${file}`;
  try {
    const response = await runtimeFetch("/api/fs/read", { directory, query: { path, directory, optional: "true" }, cache: "no-store" });
    if (response.ok) return await response.text();
  } catch {}
  try {
    const result = await getRegisteredRuntimeAPIs()?.files.readFile?.(path, { optional: true });
    return result?.content ?? null;
  } catch {
    return null;
  }
}

async function packageCommand(directory: string, packageManager: unknown): Promise<string> {
  if (typeof packageManager === "string") {
    const declared = packageManagers.find(({ name }) => packageManager.toLowerCase().startsWith(`${name}@`));
    if (declared) return declared.command;
  }
  for (const manager of packageManagers) {
    for (const file of manager.files) {
      if ((await readOptionalFile(directory, file))?.trim()) return manager.command;
    }
  }
  return "npm run";
}

async function freePort(directory: string): Promise<number> {
  try {
    const response = await runtimeFetch("/api/system/free-port", { directory, cache: "no-store" });
    if (response.ok) {
      const body: unknown = await response.json();
      if (body && typeof body === "object" && "port" in body && typeof body.port === "number"
        && Number.isInteger(body.port) && body.port > 0 && body.port <= 65535) return body.port;
    }
  } catch {}
  return 8000;
}

export async function discoverProjectAction(directory: string, actions: OpenChamberProjectAction[]) {
  const action = actions.find((entry) => {
    const script = scriptCommand.exec(entry.command.trim())?.[1];
    return (script && scriptPatterns.some((pattern) => pattern.test(script)))
      || (entry.source !== "shared" && devActionName.test(entry.name.trim()));
  });
  if (action) return { command: action.command, openUrl: action.openUrl, shared: action.source === "shared" };

  const packageJson = await readOptionalFile(directory, "package.json");
  if (packageJson) {
    try {
      const pkg: unknown = JSON.parse(packageJson);
      if (pkg && typeof pkg === "object" && "scripts" in pkg && pkg.scripts && typeof pkg.scripts === "object" && !Array.isArray(pkg.scripts)) {
        const scripts = Object.keys(pkg.scripts);
        for (const pattern of scriptPatterns) {
          const script = scripts.find((name) => /^[\w:.-]+$/.test(name) && pattern.test(name));
          if (script) {
            const prefix = await packageCommand(directory, "packageManager" in pkg ? pkg.packageManager : null);
            return { command: `${prefix} ${script}`, shared: false };
          }
        }
      }
    } catch {}
  }

  if (!(await readOptionalFile(directory, "index.html"))?.trim()) return null;
  const port = await freePort(directory);
  return { command: `python3 -m http.server ${port}`, openUrl: `http://127.0.0.1:${port}/`, shared: false };
}
