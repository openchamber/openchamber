import { signal, untracked } from "nsh";
import type { Accessor, Signal } from "nsh";

import { diffFoldLabel, type FoldClause } from "@/components/chat/engine/native/rows/foldLabel";
import { springAtRest, springOmega, stepCriticalSpring, type SpringState } from "@/lib/motion/springLoop";

export type LabelClause = FoldClause & { readonly tone: "title" | "description" | "faint"; readonly diff?: { additions: number; deletions: number }; readonly gap: number };

const OMEGA = springOmega(0.3);
const FEATHER = 16;
const REVEAL_FADE_MS = 120;
const OUT_MS = 90;
const IN_DELAY_MS = 60;
const IN_MS = 90;
const FADE_END_MS = IN_DELAY_MS + IN_MS;
const MEASURE_LIMIT_MS = 500;

export type PieceFrame = { readonly width: number | null; readonly opacity: number; readonly ghostOpacity: number; readonly reach: number | null };
export type LabelPiece = {
  readonly key: string;
  readonly clauses: readonly LabelClause[];
  readonly ghost: readonly LabelClause[];
  readonly frame: Accessor<PieceFrame> | null;
  readonly measured: (width: number) => void;
  readonly ghostMeasured: (width: number) => void;
};

type Kind = "reveal" | "fade" | "exit";
type Moving = LabelPiece & { readonly kind: Kind; readonly anchor: { after: string | null; before: string | null } | null; step: (now: number, dt: number) => boolean };

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const fadeOut = (elapsed: number) => 1 - clamp01(elapsed / OUT_MS);
const fadeIn = (elapsed: number) => clamp01((elapsed - IN_DELAY_MS) / IN_MS);

const still = (clause: LabelClause): LabelPiece => ({
  key: `still:${clause.id}`, clauses: [clause], ghost: [], frame: null, measured: () => undefined, ghostMeasured: () => undefined,
});

const leadOf = (clause: LabelClause): LabelClause => ({ ...clause, id: `lead:${clause.id}`, lead: "", text: clause.gap > 0 ? clause.lead.trimStart() : clause.lead, counts: [] });
const bodyOf = (clause: LabelClause): LabelClause => ({ ...clause, lead: "", gap: 0 });

type Resume = { spring: SpringState | null; natural: number | null; ghostWidth: number | null; readonly start: number; readonly frame: Signal<PieceFrame> };
type Carried = { readonly ghost: readonly LabelClause[]; readonly resume: Resume };

function moving(kind: Kind, key: string, clauses: readonly LabelClause[], now: number, carried?: Carried, anchor: Moving["anchor"] = null, from: readonly LabelClause[] = []): Moving & { resume: Carried["resume"] } {
  const ghost = kind === "reveal" ? [] : carried?.ghost ?? from;
  const resume: Resume = carried?.resume ?? {
    spring: null, natural: null, ghostWidth: null, start: now,
    frame: signal<PieceFrame>({ width: kind === "reveal" ? 0 : null, opacity: 0, ghostOpacity: 1, reach: null }),
  };
  const { frame } = resume;
  const target = () => (kind === "exit" ? 0 : kind === "reveal" ? (resume.natural ?? 0) + FEATHER : resume.natural ?? 0);
  return {
    kind, key, clauses, ghost, frame, anchor, resume,
    measured: (width) => { resume.natural = width; },
    ghostMeasured: (width) => { resume.ghostWidth ??= width; },
    step: (now, dt) => {
      const elapsed = now - resume.start;
      const waits = (kind !== "exit" && resume.natural === null) || (kind !== "reveal" && !resume.spring && resume.ghostWidth === null);
      if (waits) return elapsed < MEASURE_LIMIT_MS;
      resume.spring = stepCriticalSpring(resume.spring ?? { value: kind === "reveal" ? 0 : resume.ghostWidth ?? 0, velocity: 0 }, target(), OMEGA, dt);
      const reach = Math.max(0, resume.spring.value);
      const faded = kind === "reveal" ? elapsed >= REVEAL_FADE_MS : elapsed >= (kind === "fade" ? FADE_END_MS : OUT_MS);
      frame.set({
        width: kind === "reveal" ? Math.min(reach, resume.natural ?? 0) : reach,
        opacity: kind === "reveal" ? clamp01(elapsed / REVEAL_FADE_MS) : fadeIn(elapsed),
        ghostOpacity: fadeOut(elapsed),
        reach: kind === "reveal" ? reach : null,
      });
      return !(faded && springAtRest(resume.spring, target()));
    },
  };
}

export type FoldLabelMotion = {
  readonly pieces: Accessor<readonly LabelPiece[] | null>;
  readonly show: (key: string, clauses: readonly LabelClause[], animate: boolean) => void;
  readonly dispose: () => void;
};

export function createFoldLabelMotion(requestFrame: (run: (time: number) => void) => () => void): FoldLabelMotion {
  const pieces = signal<readonly LabelPiece[] | null>(null);
  let running: ReturnType<typeof moving>[] = [];
  let shown: { key: string; clauses: readonly LabelClause[] } | null = null;
  let cancel: (() => void) | null = null;
  let last: number | null = null;

  const stop = () => {
    cancel?.();
    cancel = null;
    last = null;
  };
  const settle = () => {
    stop();
    running = [];
    if (untracked(pieces) !== null) pieces.set(null);
  };
  const step = (time: number) => {
    cancel = null;
    const dt = last === null ? 0 : (time - last) / 1000;
    last = time;
    let active = false;
    for (const piece of running) active = piece.step(time, dt) || active;
    if (active) cancel = requestFrame(step);
    else settle();
  };

  const plan = (previous: readonly LabelClause[], next: readonly LabelClause[], now: number): LabelPiece[] | null => {
    const carried = new Map<string, Carried & { anchor: Moving["anchor"] }>(running.map((piece) => [piece.key, piece]));
    const change = diffFoldLabel(previous, next);
    if (change.kind === "none" && carried.size === 0) return null;
    running = [];
    const add = (...made: Parameters<typeof moving>) => {
      const piece = moving(...made);
      running.push(piece);
      return piece;
    };
    if (next.length > 0 && (change.kind === "whole" || carried.has("whole"))) {
      return [add("fade", "whole", next, now, carried.get("whole"), null, previous)];
    }
    if (change.kind === "whole") return null;
    const before = new Map(previous.map((clause) => [clause.id, clause]));
    const changes = new Map(change.kind === "clauses" ? change.clauses.map((item) => [item.id, item]) : []);
    const row: { id: string | null; piece: LabelPiece }[] = [];
    for (const clause of next) {
      const item = changes.get(clause.id);
      const word = `word:${clause.id}`;
      const reveal = `reveal:${clause.id}`;
      let piece = still(clause);
      if (item?.kind === "word" || carried.has(word)) {
        const from = before.get(item?.kind === "word" ? item.from : clause.id);
        piece = add("fade", word, [clause], now, carried.get(word), null, from ? [from] : []);
      } else if (item?.kind === "enter" || carried.has(reveal)) {
        piece = add("reveal", reveal, [clause], now, carried.get(reveal));
      } else {
        const lead = `lead:${clause.id}`;
        const gone = `leadexit:${clause.id}`;
        const old = before.get(clause.id);
        if (clause.lead && ((item?.kind === "same" || item?.kind === "count") && item.lead === "enter" || carried.has(lead))) {
          row.push({ id: null, piece: add("reveal", lead, [leadOf(clause)], now, carried.get(lead)) });
          piece = still(bodyOf(clause));
        } else if (!clause.lead && ((item?.kind === "same" || item?.kind === "count") && item.lead === "exit" && old || carried.has(gone))) {
          row.push({ id: null, piece: add("exit", gone, [], now, carried.get(gone), null, old ? [leadOf(old)] : []) });
        }
      }
      row.push({ id: clause.id, piece });
    }
    const place = (piece: LabelPiece, anchor: NonNullable<Moving["anchor"]>) => {
      const after = row.findIndex((item) => item.id !== null && item.id === anchor.after);
      const ahead = row.findIndex((item) => item.id !== null && item.id === anchor.before);
      row.splice(after >= 0 ? after + 1 : ahead >= 0 ? ahead : row.length, 0, { id: null, piece });
    };
    const leaving = new Set<string>();
    if (change.kind === "clauses") {
      for (const exit of change.exits) {
        const key = `exit:${exit.id}`;
        const clause = before.get(exit.id);
        if (!clause) continue;
        leaving.add(key);
        place(add("exit", key, [], now, carried.get(key), exit, [clause]), exit);
      }
    }
    for (const [key, piece] of carried) {
      if (!piece.anchor || leaving.has(key) || next.some((clause) => `exit:${clause.id}` === key)) continue;
      place(add("exit", key, [], now, piece, piece.anchor), piece.anchor);
    }
    return running.length > 0 ? row.map(({ piece }) => piece) : null;
  };

  return {
    pieces,
    show(key, clauses, animate) {
      const previous = shown;
      shown = { key, clauses };
      if (!previous || previous.key !== key || !animate) {
        settle();
        return;
      }
      const next = plan(previous.clauses, clauses, last ?? performance.now());
      if (!next) {
        settle();
        return;
      }
      pieces.set(next);
      cancel ??= requestFrame(step);
    },
    dispose: stop,
  };
}

export const revealMask = (reach: number | null, rtl: boolean): string | undefined => (
  reach === null ? undefined : `linear-gradient(to ${rtl ? "left" : "right"}, #000 ${Math.max(0, reach - FEATHER)}px, transparent ${reach}px)`
);
