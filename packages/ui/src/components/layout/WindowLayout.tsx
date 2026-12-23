import React from 'react';
import { ContextWindowLayout } from './ContextWindowLayout';
import { MainLayout } from './MainLayout';
import { useProductTour } from '@/hooks/useProductTour';
import { isContextWindow } from '@/lib/contextWindow/role';
import { isVSCodeRuntime } from '@/lib/desktop';
import { TrackerItemRequests } from '@/components/sourceBoard/trackerItemRequest';
import { AccountConsentPrompt } from '@/components/sections/machines/AccountConsentPrompt';

function TourGate() {
  const { Tour, hidden, close } = useProductTour();
  return Tour ? <Tour hidden={hidden} onClose={close} /> : null;
}

export const WindowLayout: React.FC = () => (isContextWindow() ? <ContextWindowLayout /> : <>
  <TrackerItemRequests />
  <AccountConsentPrompt />
  <MainLayout />
  {!isVSCodeRuntime() && <TourGate />}
</>);
