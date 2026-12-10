import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const SAMPLE_MS = [0, 450, 900, 1800, 2250, 3150, 4500, 5400, 6300, 6800, 7200, 7650, 8100, 8550, 9000];
const COLOR = "#262521";
const SIZE = 64;
const here = path.dirname(new URL(import.meta.url).pathname);
const fromUi = createRequire(path.join(here, "..", "..", "ui", "package.json"));
const { Window } = (await import(fromUi.resolve("happy-dom"))) as typeof import("happy-dom");

type Call = [string, ...unknown[]];

const win = new Window({ url: "http://localhost" });
let now = 0;
let pending: ((time: number) => void) | null = null;
const frames: Call[][] = [];
let current: Call[] = [];

const recorder = () => {
  const gradient = (args: unknown[]) => ({ addColorStop: (offset: number, color: string) => current.push(["addColorStop", offset, color]), args });
  const target: Record<string, unknown> = {
    createLinearGradient: (...args: number[]) => {
      current.push(["createLinearGradient", ...args]);
      return gradient(args);
    },
    getImageData: () => ({ data: [0x26, 0x25, 0x21, 255] }),
  };
  return new Proxy(target, {
    get: (object, key: string) => (key in object ? object[key] : (...args: unknown[]) => current.push([key, ...args])),
    set: (_, key: string, value) => {
      current.push([`=${key}`, typeof value === "object" ? "gradient" : value]);
      return true;
    },
  });
};

const globals: Record<string, unknown> = {
  window: win,
  document: win.document,
  navigator: win.navigator,
  HTMLElement: win.HTMLElement,
  Node: win.Node,
  Element: win.Element,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (callback: (time: number) => void) => {
    pending = callback;
    return 1;
  },
  cancelAnimationFrame: () => {
    pending = null;
  },
};
for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
Object.defineProperty(win, "devicePixelRatio", { value: 1 });
performance.now = () => now;
(win.HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = recorder;

const React = (await import(fromUi.resolve("react"))) as typeof import("react");
const { act } = React;
const { createRoot } = (await import(fromUi.resolve("react-dom/client"))) as typeof import("react-dom/client");
const { LevitatingLogo } = await import("../../ui/src/components/ui/LevitatingLogo");

const host = win.document.createElement("div");
win.document.body.append(host);
const root = createRoot(host as unknown as HTMLElement);
let done = 0;
await act(async () => root.render(React.createElement(LevitatingLogo, { size: SIZE, color: COLOR, onDone: () => done++ })));
for (const at of SAMPLE_MS) {
  current = [];
  const tick = pending;
  pending = null;
  await act(async () => tick?.(at));
  frames.push(current.filter((call) => call[0] !== "setTransform" && call[0] !== "clearRect" && call[0] !== "fillRect"));
}
await act(async () => root.unmount());

const out = path.join(here, "..", "units", "levitating-logo", "react.frames.json");
writeFileSync(out, `${JSON.stringify({ source: "react", size: SIZE, color: COLOR, samples: SAMPLE_MS.map((ms, i) => ({ ms, calls: frames[i] })), doneAfterLast: done }, null, 1)}\n`);
console.log(`levitating-logo: ${frames.length} frames, done ${done}`);
process.exit(0);
