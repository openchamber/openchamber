import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import { PROBE_KEY } from "../../harness/probe";
import reactFrames from "../../units/levitating-logo/react.frames.json";
import reactLight from "../../units/levitating-logo/react.light.layout.json";
import { CANVAS_SCALE, CUBE_SCALE, drawLogo, levitate, levitationProgress, LEVITATION_DURATION_MS, parseRgb } from "../../src/ui/levitating-logo/levitation";
import type { LogoContext, LogoGradient } from "../../src/ui/levitating-logo/levitation";

type CanvasArgument = string | number;
type Call = [name: string, ...args: CanvasArgument[]];

const roundNumber = (value: number) => Math.round(value * 1e6) / 1e6;
const round = (value: CanvasArgument) =>
  value === String(value)
    ? value.replace(/\d+\.\d+/g, (number) => String(roundNumber(Number(number))))
    : roundNumber(Number(value));

function record(ms: number): Call[] {
  const calls: Call[] = [];
  const push = (name: string) => (...args: CanvasArgument[]) => {
    calls.push([name, ...args]);
  };
  const ctx = {
    beginPath: push("beginPath"),
    moveTo: push("moveTo"),
    lineTo: push("lineTo"),
    closePath: push("closePath"),
    fill: push("fill"),
    stroke: push("stroke"),
    createLinearGradient: (...args: number[]) => {
      calls.push(["createLinearGradient", ...args]);
      return { addColorStop: (offset: number, color: string) => calls.push(["addColorStop", offset, color]) };
    },
    set fillStyle(value: string | LogoGradient) {
      calls.push(["=fillStyle", value === String(value) ? value : "gradient"]);
    },
    set strokeStyle(value: string) {
      calls.push(["=strokeStyle", value]);
    },
    set lineWidth(value: number) {
      calls.push(["=lineWidth", value]);
    },
    set lineJoin(value: LogoContext["lineJoin"]) {
      calls.push(["=lineJoin", value]);
    },
    set lineCap(value: LogoContext["lineCap"]) {
      calls.push(["=lineCap", value]);
    },
  } satisfies LogoContext;
  const size = reactFrames.size;
  drawLogo(ctx, levitate(levitationProgress(ms)), size * CANVAS_SCALE, size * CUBE_SCALE, parseRgb(reactFrames.color));
  return calls;
}

describe("LevitatingLogo", () => {
  test("draws, at every sampled moment of the 9 s sequence, the paths, fills and strokes React draws", () => {
    for (const sample of reactFrames.samples) {
      const ours = record(sample.ms).map((call) => call.map(round));
      const theirs = sample.calls.map((call) => call.map(round));
      expect({ ms: sample.ms, calls: ours }).toEqual({ ms: sample.ms, calls: theirs });
    }
  });

  test("its canvas is three times the logo, centred on it", async () => {
    const app = await openUnit("levitating-logo", { clock: {} });
    const node = reactLight.nodes[0];
    const layout = app.layout("id:levitating-logo");
    expect({ x: layout?.x, y: layout?.y, width: layout?.width, height: layout?.height }).toEqual(node.bounds);
  });

  test("runs for 9 s on the clock and then reports it is done, once", async () => {
    const app = await openUnit("levitating-logo-motion", { clock: {} });
    await app.clock?.runFor(1000);
    expect(probeCount(app, "done")).toBe(0);
    await app.clock?.runFor(LEVITATION_DURATION_MS);
    expect(probeCount(app, "done")).toBe(1);
    const after = (app.storage()[PROBE_KEY] ?? "").split("\n").find((call) => call.startsWith("done-after:"));
    const ms = Number(after?.slice("done-after:".length));
    expect(ms >= LEVITATION_DURATION_MS && ms <= LEVITATION_DURATION_MS + 34).toBe(true);
    await app.clock?.runFor(1000);
    expect(probeCount(app, "done")).toBe(1);
  });

  test("with reduced motion it does not levitate and is done at once", async () => {
    const app = await openUnit("levitating-logo-motion", { clock: {}, reducedMotion: true });
    await app.clock?.runFor(16);
    expect(probeCount(app, "done")).toBe(1);
  });
});
