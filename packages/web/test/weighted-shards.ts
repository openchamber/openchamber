import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BaseSequencer, type TestSpecification } from 'vitest/node';

import { splitByWeight } from '../../../scripts/lib/shard.mjs';
import durations from './durations.json' with { type: 'json' };

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// What a file not in durations.json takes on average on a CI runner.
const USUAL_SECONDS = 0.4;

const secondsByFile = new Map(Object.entries(durations));
const secondsOf = (spec: TestSpecification) =>
  secondsByFile.get(path.relative(webRoot, spec.moduleId).replaceAll(path.sep, '/')) ?? USUAL_SECONDS;

/**
 * Splits `--shard` by recorded seconds and starts the slow files first.
 * Vitest splits by file count, and one Git suite here takes as long as 300
 * other files, so its parts would differ by minutes. A file missing from
 * durations.json still runs; it only counts as an average one.
 */
export default class WeightedShards extends BaseSequencer {
  async shard(files: TestSpecification[]) {
    const { shard } = this.ctx.config;
    if (!shard) return files;
    const ordered = [...files].sort((a, b) => (a.moduleId < b.moduleId ? -1 : a.moduleId > b.moduleId ? 1 : 0));
    return splitByWeight(ordered, shard.count, secondsOf)[shard.index - 1] ?? [];
  }

  async sort(files: TestSpecification[]) {
    if (!this.ctx.config.shard) return super.sort(files);
    return [...files].sort((a, b) => secondsOf(b) - secondsOf(a));
  }
}
