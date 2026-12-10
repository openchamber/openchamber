const COMMIT = /perf commit: (\d+) ops, (\d+)µs \(list js (\d+)µs\), (\d+) mount items/;
const TURN = /perf turn: (\d+)µs \(timers and tasks (\d+)µs\)/;
const PHASE = /PHASE (\S+)/;

export function parse(text) {
  const phases = new Map();
  let phase = "mount";
  const bucket = () => {
    if (!phases.has(phase)) phases.set(phase, { commits: 0, jsCommits: 0, ops: 0, commitUs: 0, listJsUs: 0, turns: 0, turnUs: 0, tasksUs: 0, jsUsList: [] });
    return phases.get(phase);
  };
  for (const line of text.split("\n")) {
    const p = PHASE.exec(line);
    if (p) {
      phase = p[1];
      continue;
    }
    const c = COMMIT.exec(line);
    if (c) {
      const b = bucket();
      b.commits += 1;
      const ops = Number(c[1]);
      if (ops > 0) b.jsCommits += 1;
      b.ops += ops;
      b.commitUs += Number(c[2]);
      b.listJsUs += Number(c[3]);
      b.jsUsList.push(Number(c[3]));
      continue;
    }
    const t = TURN.exec(line);
    if (t) {
      const b = bucket();
      b.turns += 1;
      b.turnUs += Number(t[1]);
      b.tasksUs += Number(t[2]);
    }
  }
  const quantile = (values, q) => {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  };
  const summary = {};
  for (const [name, b] of phases) {
    summary[name] = {
      commits: b.commits,
      commitsWithJsOps: b.jsCommits,
      ops: b.ops,
      commitMs: +(b.commitUs / 1000).toFixed(1),
      jsInCommitMs: +(b.listJsUs / 1000).toFixed(1),
      jsPerCommitP50Us: quantile(b.jsUsList, 0.5),
      jsPerCommitP95Us: quantile(b.jsUsList, 0.95),
      jsPerCommitMaxUs: quantile(b.jsUsList, 1),
      turns: b.turns,
      timersAndTasksMs: +(b.tasksUs / 1000).toFixed(1),
    };
  }
  return summary;
}
