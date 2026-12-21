import type { ReceivedPageItem } from '@/lib/received-pages/api';

import { ReceivedPagesList } from './received/ReceivedPagesList';
import { WaitingAnswersSection } from './WaitingAnswersList';
import { hasWaitingAnswers, useWaitingAnswersStore } from './waitingAnswersStore';

export function SharedPagesList({ onOpenReceived, onOpenSession }: {
  onOpenReceived: (page: ReceivedPageItem, title: string) => void;
  onOpenSession: (sessionId: string) => void;
}) {
  const waitingShown = useWaitingAnswersStore(hasWaitingAnswers);
  if (!waitingShown) return <ReceivedPagesList onOpen={onOpenReceived} />;
  return (
    <div className="flex flex-col">
      <WaitingAnswersSection onOpenSession={onOpenSession} />
      <ReceivedPagesList onOpen={onOpenReceived} captioned />
    </div>
  );
}
