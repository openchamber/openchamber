import { MobileFullscreenSurface } from '@/apps/MobileFullscreenSurface';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';

import type { SharedPageRoute } from '../pageRoute';
import { SharedPageBody } from './SharedPageBody';

export function SharedPageView({ route, title, variant, onClose, onAddedToChat, onOpenedChat, canAddToChat }: {
  route: SharedPageRoute;
  title: string;
  variant?: 'fullscreen' | 'dialog';
  onClose: () => void;
  onAddedToChat?: () => void;
  onOpenedChat?: () => void;
  canAddToChat?: boolean;
}) {
  return (
    <MobileFullscreenSurface
      open
      variant={variant}
      onClose={onClose}
      ariaLabel={title}
      title={title}
    >
      <ErrorBoundary>
        <SharedPageBody route={route} onAddedToChat={onAddedToChat} onOpenedChat={onOpenedChat} canAddToChat={canAddToChat} />
      </ErrorBoundary>
    </MobileFullscreenSurface>
  );
}
