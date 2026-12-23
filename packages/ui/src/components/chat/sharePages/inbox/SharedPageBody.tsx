import type { SharedPageRoute } from '../pageRoute';
import { ReceivedPagePanel } from '../received/ReceivedPagePanel';
import { SentPagePanel } from '../sent/SentPagePanel';

export function SharedPageBody({ route, onAddedToChat, onOpenedChat, canAddToChat }: {
  route: SharedPageRoute;
  onAddedToChat?: () => void;
  onOpenedChat?: () => void;
  canAddToChat?: boolean;
}) {
  return route.kind === 'received'
    ? <ReceivedPagePanel receivedId={route.receivedId} onAddedToChat={onAddedToChat} canAddToChat={canAddToChat} />
    : <SentPagePanel sessionId={route.sessionId} callId={route.callId} onOpenedChat={onOpenedChat} />;
}
