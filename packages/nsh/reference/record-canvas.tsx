import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const SAMPLE_MS = [0, 450, 900, 1800, 2250, 3150, 4500, 5400, 6300, 6800, 7200, 7650, 8100, 8550, 9000];
const COLOR = "#262521";
const SIZE = 64;
const here = path.dirname(new URL(import.meta.url).pathname);
const fromUi = createRequire(path.join(here, "..", "..", "ui", "package.json"));
// SAFETY: Resolving from the UI workspace loads its declared happy-dom package.
const { Window } = (await import(fromUi.resolve("happy-dom"))) as typeof import("happy-dom");

type Call = [string, ...unknown[]];

const win = new Window({ url: "http://localhost" });
let now = 0;
let pending: ((time: number) => void) | null = null;
const frames: Call[][] = [];
let current: Call[] = [];

const recorder = () => {
  const gradient = (args: number[]) => ({ addColorStop: (offset: number, color: string) => current.push(["addColorStop", offset, color]), args });
  const target = {
    createLinearGradient: (...args: number[]) => {
      current.push(["createLinearGradient", ...args]);
      return gradient(args);
    },
    getImageData: () => ({ data: [0x26, 0x25, 0x21, 255] }),
  };
  return new Proxy(target, {
    get: (object, key: string) => {
      if (key === "createLinearGradient" || key === "getImageData") return object[key];
      return (...args: unknown[]) => current.push([key, ...args]);
    },
    set: (_, key: string, value) => {
      const isGradient = value === null || (Object(value) === value && !(value instanceof Function));
      current.push([`=${key}`, isGradient ? "gradient" : value]);
      return true;
    },
  });
};

const globals = {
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
Object.defineProperty(win.HTMLCanvasElement.prototype, "getContext", { value: recorder });

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { LevitatingLogo } = await import("../../ui/src/components/ui/LevitatingLogo");

const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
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
