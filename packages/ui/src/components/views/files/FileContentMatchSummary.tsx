import React from 'react';

import { FileTypeIcon } from '@/components/icons/FileTypeIcon';
import { MatchHighlight } from '@/components/ui/MatchHighlight';
import type { FileContentSearchMatch } from '@/lib/api/types';
import { matchSegments } from '@/lib/search/matchSegments';

const splitRelativePath = (relativePath: string): { name: string; directory: string } => {
  const slash = relativePath.lastIndexOf('/');
  return slash === -1
    ? { name: relativePath, directory: '' }
    : { name: relativePath.slice(slash + 1), directory: relativePath.slice(0, slash) };
};

export const FileContentMatchSummary: React.FC<{ match: FileContentSearchMatch }> = ({ match }) => {
  const { name, directory } = splitRelativePath(match.relativePath);
  return (
    <span className="flex w-full min-w-0 flex-col gap-0.5">
      <span className="flex w-full min-w-0 items-center gap-1.5">
        <FileTypeIcon filePath={match.path} className="size-3.5 flex-shrink-0" />
        <span className="min-w-0 flex-shrink truncate typography-meta" dir="auto">{name}</span>
        {directory ? (
          <span
            className="oc-ui-start-align min-w-0 flex-1 truncate typography-micro text-muted-foreground"
            style={{ direction: 'rtl' }}
          >
            {`\u200E${directory}\u200E`}
          </span>
        ) : <span className="flex-1" />}
        <span className="flex-shrink-0 typography-micro tabular-nums text-muted-foreground">{match.line}</span>
      </span>
      <span className="block w-full min-w-0 truncate font-mono typography-micro text-muted-foreground" dir="ltr">
        {match.cutStart ? '…' : null}
        <MatchHighlight segments={matchSegments(match.text, match.ranges)} />
      </span>
    </span>
  );
};
