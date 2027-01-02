import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Step } from '../types.ts';
import type { SceneResult } from './scene.ts';
import type { Route } from './routes.ts';
import { coverageOf } from './routes.ts';

export type ReportInput = {
  pair: string;
  states: string[];
  results: SceneResult[];
  routes: Route[];
  standsCount: number;
  outPath: string;
  elapsed: number;
  comparedAtAll: number;
};

export const reportRun = (input: ReportInput): number => {
  const differencesOut = input.results.flatMap((result) => result.diffs);
  const firstStepOf = new Map<string, number>();
  for (const diff of differencesOut) {
    const step = firstStepOf.get(diff.scene);
    if (step === undefined || diff.step < step) firstStepOf.set(diff.scene, diff.step);
  }
  const firstDiffs = differencesOut.filter((diff) => diff.step === firstStepOf.get(diff.scene));
  const causes = new Map<string, { name: string; count: number; example: string }>();
  for (const diff of firstDiffs) {
    const entry = causes.get(diff.name);
    if (entry) entry.count += 1;
    else causes.set(diff.name, { name: diff.name, count: 1, example: `${diff.scene}#${diff.step} ${diff.request}` });
  }
  const causeList = [...causes.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const coverageOut = coverageOf(input.routes);
  const minimizedOut: Record<string, Step[]> = {};
  for (const result of input.results) if (result.minimized) minimizedOut[result.scene.id] = result.minimized.steps;
  const output = {
    pair: input.pair,
    states: input.states,
    scenes: input.results.length,
    steps: input.comparedAtAll,
    differences: differencesOut,
    coverage: coverageOut,
    minimized: minimizedOut,
  };
  mkdirSync(path.dirname(path.resolve(input.outPath)), { recursive: true });
  writeFileSync(input.outPath, `${JSON.stringify(output, null, 2)}\n`);

  if (causeList.length > 0) {
    console.log(`causes (${differencesOut.length} differences, ${firstDiffs.length} in first differing steps, ${causeList.length} names):`);
    for (const cause of causeList.slice(0, 40)) {
      const line = `${String(cause.count).padStart(5)}  ${cause.name}  e.g. ${cause.example}`;
      console.log(line.length > 200 ? line.slice(0, 200) : line);
    }
  } else {
    console.log('0 differences');
  }
  console.log(`compared ${input.results.length} scenes, ${input.comparedAtAll} steps in ${input.elapsed.toFixed(1)} s (${(input.comparedAtAll / Math.max(input.elapsed, 0.001)).toFixed(1)} steps/s total, ${(input.comparedAtAll / Math.max(input.elapsed, 0.001) / Math.max(input.standsCount, 1)).toFixed(1)} per stand)`);
  const answeredCount = coverageOut.filter((item) => item.answered).length;
  console.log(`coverage: ${answeredCount}/${input.routes.length} addresses answered with status < 400`);
  for (const item of coverageOut) {
    if (!item.answered) console.log(`${String(item.requests).padStart(5)}  ${item.method} ${item.path}`);
  }

  if (differencesOut.length > 0) return 1;
  if (input.comparedAtAll === 0) return 2;
  return 0;
};
