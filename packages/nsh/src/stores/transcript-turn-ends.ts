import type { Turn } from "../chat/rows";
import { footerMovesOn, lineFollows } from "../chat/turns";

export function createTurnEnds({ turns, turnAt, promptsAreOwn }: {
  turns: () => readonly Turn[];
  turnAt: (turnId: string) => number | undefined;
  promptsAreOwn: () => boolean;
}) {
  let movedFooters = new Set<string>();
  let linesBelow = new Set<string>();

  const readAll = (own: boolean) => {
    movedFooters = new Set(turns().filter((turn, at) => footerMovesOn(turn, turns()[at + 1], own)).map((turn) => turn.id));
    linesBelow = new Set(turns().filter((_, at) => lineFollows(turns()[at + 1], own)).map((turn) => turn.id));
  };

  const withMovedFooters = (dirty: ReadonlySet<string>): ReadonlySet<string> => {
    const own = promptsAreOwn();
    const all = new Set(dirty);
    for (const id of dirty) {
      const at = turnAt(id);
      if (at === undefined) continue;
      for (const index of [at - 1, at]) {
        const turn = turns()[index];
        if (!turn) continue;
        const next = turns()[index + 1];
        for (const [known, now] of [[movedFooters, footerMovesOn(turn, next, own)], [linesBelow, lineFollows(next, own)]] as const) {
          if (now === known.has(turn.id)) continue;
          if (!known.delete(turn.id)) known.add(turn.id);
          all.add(turn.id);
        }
      }
    }
    return all;
  };

  return {
    readAll,
    withMovedFooters,
    footerMovesOn: (turnId: string) => movedFooters.has(turnId),
    lineFollows: (turnId: string) => linesBelow.has(turnId),
  };
}
