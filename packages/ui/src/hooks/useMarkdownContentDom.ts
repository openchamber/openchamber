import React from 'react';
import { bindMarkdownCopy } from '@/components/chat/markdown/bindMarkdownCopy';
import { MarkdownWindow } from '@/components/chat/markdown/markdownWindow';

export function useMarkdownContentDom(content: string, windowed: boolean, copyEnabled: boolean) {
  const container = React.useRef<HTMLDivElement>(null);
  const blockWindow = React.useMemo(() => windowed ? new MarkdownWindow() : null, [windowed]);

  React.useLayoutEffect(() => {
    const element = container.current;
    if (!blockWindow || !element) return;
    blockWindow.attach(element);
    return () => blockWindow.detach();
  }, [blockWindow]);
  React.useLayoutEffect(() => {
    blockWindow?.update();
  }, [blockWindow, content]);
  React.useEffect(() => {
    const element = container.current;
    if (element && copyEnabled) return bindMarkdownCopy(element);
  }, [copyEnabled]);
  return { container, blockWindow };
}
