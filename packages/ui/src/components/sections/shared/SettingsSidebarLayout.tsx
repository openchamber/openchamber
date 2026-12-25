import React from 'react';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';

interface SettingsSidebarLayoutProps {
  header?: React.ReactNode;
  children: React.ReactNode;
}

export const SettingsSidebarLayout: React.FC<SettingsSidebarLayoutProps> = ({
  header,
  children,
}) => {
  const scrollRef = React.useRef<HTMLElement | null>(null);
  const [showTopShadow, setShowTopShadow] = React.useState(false);
  const [showBottomShadow, setShowBottomShadow] = React.useState(false);
  
  const updateScrollShadows = React.useCallback(() => {
    const el = scrollRef.current;
    if (!el) {
      setShowTopShadow(false);
      setShowBottomShadow(false);
      return;
    }
    const canScroll = el.scrollHeight > el.clientHeight + 1;
    if (!canScroll) {
      setShowTopShadow(false);
      setShowBottomShadow(false);
      return;
    }
    setShowTopShadow(el.scrollTop > 1);
    setShowBottomShadow(el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  }, []);

  React.useEffect(() => {
    updateScrollShadows();
  }, [children, updateScrollShadows]);

  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => updateScrollShadows();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [updateScrollShadows]);

  return (
    <div className="flex h-full flex-col bg-background">
      {header}

      <div className="relative flex flex-1 min-h-0 flex-col">
        <ScrollableOverlay
          ref={scrollRef as unknown as React.Ref<HTMLElement>}
          outerClassName="flex-1 min-h-0"
          className="space-y-0.5 px-3 py-2 overflow-x-hidden"
        >
          {children}
        </ScrollableOverlay>

        {showTopShadow && (
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-4"
            style={{ background: 'linear-gradient(to bottom, var(--surface-background) 0%, transparent 100%)' }}
          />
        )}
        {showBottomShadow && (
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-6"
            style={{ background: 'linear-gradient(to top, var(--surface-background) 0%, transparent 100%)' }}
          />
        )}
      </div>
    </div>
  );
};
