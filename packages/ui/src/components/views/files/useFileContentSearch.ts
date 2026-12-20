import React from 'react';

import type {
  FileContentSearchMatch,
  FileContentSearchQuery,
  FileContentSearchOutcome,
  FileContentSearchStop,
} from '@/lib/api/types';

const FILE_CONTENT_SEARCH_LIMIT = 200;

export const fileContentMatchKey = (match: FileContentSearchMatch): string => `${match.path}:${match.line}:${match.column}`;

export type FileContentSearchState =
  | { status: 'idle' }
  | { status: 'searching' }
  | { status: 'results'; directory: string; matches: FileContentSearchMatch[]; stopped: FileContentSearchStop | null }
  | { status: 'invalid-pattern'; message: string }
  | { status: 'unavailable' }
  | { status: 'failed'; message: string };

type Options = {
  searchContents: ((payload: FileContentSearchQuery) => Promise<FileContentSearchOutcome>) | undefined;
  directory: string;
  query: string;
  regex: boolean;
  includeHidden: boolean;
  respectGitignore: boolean;
  active: boolean;
};

const IDLE: FileContentSearchState = { status: 'idle' };
const SEARCHING: FileContentSearchState = { status: 'searching' };

type Answer = { directory: string; state: FileContentSearchState };

export const useFileContentSearch = ({
  searchContents,
  directory,
  query,
  regex,
  includeHidden,
  respectGitignore,
  active,
}: Options): FileContentSearchState => {
  const [answer, setAnswer] = React.useState<Answer>({ directory, state: IDLE });
  const searching = active && Boolean(searchContents) && Boolean(directory) && Boolean(query.trim());

  React.useEffect(() => {
    if (!searching || !searchContents) {
      setAnswer({ directory, state: IDLE });
      return;
    }

    const abort = new AbortController();
    let cancelled = false;
    setAnswer({ directory, state: SEARCHING });

    searchContents({
      directory,
      query,
      regex,
      limit: FILE_CONTENT_SEARCH_LIMIT,
      includeHidden,
      respectGitignore,
      signal: abort.signal,
    })
      .then((outcome) => {
        if (cancelled) return;
        setAnswer({
          directory,
          state: outcome.status === 'ok'
            ? { status: 'results', directory, matches: outcome.matches, stopped: outcome.stopped }
            : outcome,
        });
      })
      .catch((error) => {
        if (cancelled) return;
        setAnswer({ directory, state: { status: 'failed', message: error instanceof Error ? error.message : String(error) } });
      });

    return () => {
      cancelled = true;
      abort.abort();
    };
  }, [directory, includeHidden, query, regex, respectGitignore, searchContents, searching]);

  const answerFromAnotherDirectory = answer.directory !== directory;
  if (answerFromAnotherDirectory) return searching ? SEARCHING : IDLE;
  return answer.state;
};
