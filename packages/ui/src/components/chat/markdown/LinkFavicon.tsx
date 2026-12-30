import React from 'react';
import { LINK_ICON_CLASS, TOOL_LINK_ICON_CLASS, linkIcon, mountLinkIcon } from './linkIcon';

export function LinkFavicon({ href, tool = false }: { href: string; tool?: boolean }) {
  const icon = React.useMemo(() => linkIcon(href), [href]);
  const mount = React.useCallback((frame: HTMLSpanElement | null) => {
    if (frame && icon) return mountLinkIcon(frame, icon);
  }, [icon]);
  return icon && <span ref={mount} data-message-image-export-exclude={tool ? undefined : 'true'}
    className={tool ? TOOL_LINK_ICON_CLASS : LINK_ICON_CLASS} />;
}
