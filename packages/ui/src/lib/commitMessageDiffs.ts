import { mapWithConcurrency } from './concurrency';
import * as gitHttp from './gitApiHttp';

const COMMIT_DIFF_FILE_LIMIT = 30;
const COMMIT_DIFF_TOTAL_CHAR_LIMIT = 120_000;
const COMMIT_DIFF_CONCURRENCY = 2;

export const collectSelectedFileDiffs = async (directory: string, files: string[], isCurrentRuntime: () => boolean): Promise<string> => {
  const limited = files.slice(0, COMMIT_DIFF_FILE_LIMIT);
  const chunks = await mapWithConcurrency(limited, COMMIT_DIFF_CONCURRENCY, async (path) => {
    if (!isCurrentRuntime()) return '';
    try {
      const [staged, unstaged] = await Promise.all([
        gitHttp.getGitDiff(directory, { path, staged: true }).catch(() => null),
        gitHttp.getGitDiff(directory, { path, staged: false }).catch(() => null),
      ]);
      const text = [staged?.diff, unstaged?.diff]
        .filter((diff): diff is string => typeof diff === 'string' && diff.trim().length > 0)
        .join('\n');
      return text ? text : `--- ${path} (no textual diff available)`;
    } catch {
      return `--- ${path} (diff unavailable)`;
    }
  });

  let total = '';
  for (const chunk of chunks) {
    if (total.length + chunk.length > COMMIT_DIFF_TOTAL_CHAR_LIMIT) {
      total += '\n[remaining diffs truncated]';
      break;
    }
    total += (total ? '\n\n' : '') + chunk;
  }
  if (files.length > limited.length) {
    total += `\n[${files.length - limited.length} more selected files omitted]`;
  }
  return total;
};
