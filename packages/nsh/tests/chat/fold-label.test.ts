import { expect, test } from "nsh/test";

import { foldClauses } from "../../src/chat/FoldLabel";
import { createFoldLabelMotion, type LabelClause, type LabelPiece } from "../../src/chat/fold-label-motion";
import type { ActivityCounts } from "../../src/chat/activity-summary";

const none: ActivityCounts = { explored: false, searchedWeb: false, commands: 0, subagents: 0, files: 0, additions: 0, deletions: 0, countsComplete: true, steps: 0 };
const worked = (more: Partial<ActivityCounts>) => foldClauses({ ...none, steps: 1, ...more }, false, 0);

function label() {
  let time = performance.now();
  let frame: ((time: number) => void) | null = null;
  const motion = createFoldLabelMotion((run) => {
    frame = run;
    return () => { frame = null; };
  });
  const pieces = () => motion.pieces() ?? [];
  const measure = (list: readonly LabelPiece[]) => {
    for (const piece of list) {
      piece.measured(piece.clauses.reduce((sum, clause) => sum + clause.text.length * 6, 0));
      piece.ghostMeasured(piece.ghost.reduce((sum, clause) => sum + clause.text.length * 6, 0));
    }
  };
  return {
    motion, pieces,
    show: (clauses: readonly LabelClause[], key = "fold") => motion.show(key, clauses, true),
    run(ms: number) {
      for (let passed = 0; passed < ms; passed += 16) {
        measure(pieces());
        time += 16;
        const due = frame;
        frame = null;
        due?.(time);
      }
    },
    width: (key: string) => pieces().find((piece) => piece.key === key)?.frame?.().width ?? null,
  };
}

test("new work opens from its start beside the words that stay", () => {
  const page = label();
  page.show(worked({ commands: 1 }));
  expect(page.motion.pieces()).toBe(null);
  page.show(worked({ commands: 1, explored: true }));
  expect(page.pieces().map((piece) => piece.key)).toEqual(["still:worked", "still:commands", "reveal:explored"]);
  expect(page.width("reveal:explored")).toBe(0);
  page.run(64);
  const early = page.width("reveal:explored") ?? 0;
  expect(early > 0 && early < 102).toBe(true);
  page.run(500);
  expect(page.motion.pieces()).toBe(null);
});

test("Working becomes Worked as one crossfade", () => {
  const page = label();
  page.show(foldClauses(none, true, 0));
  page.show(worked({ commands: 2 }));
  expect(page.pieces().map((piece) => piece.key)).toEqual(["whole"]);
  page.run(32);
  const frame = page.pieces()[0]?.frame?.();
  expect((frame?.ghostOpacity ?? 0) > 0).toBe(true);
  expect(frame?.opacity).toBe(0);
  page.run(700);
  expect(page.motion.pieces()).toBe(null);
});

test("a number that grows changes in place", () => {
  const page = label();
  page.show(worked({ commands: 2 }));
  page.show(worked({ commands: 3 }));
  expect(page.motion.pieces()).toBe(null);
});

test("work that goes away closes where it stood, and more work meanwhile does not restart it", () => {
  const page = label();
  page.show(worked({ commands: 1, subagents: 1 }));
  page.show(worked({ commands: 1 }));
  expect(page.pieces().map((piece) => piece.key)).toEqual(["still:worked", "still:commands", "exit:subagents"]);
  page.run(80);
  const before = page.width("exit:subagents") ?? 0;
  page.show(worked({ commands: 1, searchedWeb: true }));
  page.run(16);
  expect((page.width("exit:subagents") ?? Infinity) < before).toBe(true);
  expect(page.pieces().some((piece) => piece.key === "reveal:researched")).toBe(true);
});

test("a cell that takes another row shows its label at once", () => {
  const page = label();
  page.show(worked({ commands: 1 }), "a");
  page.show(worked({ explored: true }), "b");
  expect(page.motion.pieces()).toBe(null);
});

test("the separator before work that stays opens together with the changed files in front of it", () => {
  const page = label();
  page.show(worked({ explored: true }));
  page.show(worked({ explored: true, files: 1 }));
  expect(page.pieces().map((piece) => piece.key)).toEqual(["still:worked", "reveal:files", "lead:explored", "still:explored"]);
  expect(page.pieces().map((piece) => piece.clauses.map((clause) => clause.lead + clause.text).join(""))).toEqual(["Worked ·", "Changed 1 file", "· ", "Explored codebase"]);
  page.run(700);
  expect(page.motion.pieces()).toBe(null);
});
