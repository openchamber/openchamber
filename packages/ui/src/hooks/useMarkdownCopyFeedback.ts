import React from 'react';
import { copyTextToClipboard } from '@/lib/clipboard';
import { afterDelay } from '@/lib/timing/afterDelay';

export function useMarkdownCopyFeedback() {
  const [copied, setCopied] = React.useState(false);
  const cancelReset = React.useRef<(() => void) | null>(null);
  React.useEffect(() => () => cancelReset.current?.(), []);
  const copy = async (source: string) => {
    const result = await copyTextToClipboard(source);
    if (!result.ok) return;
    setCopied(true);
    cancelReset.current?.();
    cancelReset.current = afterDelay(2000, () => setCopied(false));
  };
  return { copied, copy };
}
