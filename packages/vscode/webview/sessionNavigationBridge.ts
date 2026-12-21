import { applyVSCodeSessionNavigation, vscodeSessionNavigationSchema } from '@openchamber/ui/apps/vscodeSessionNavigation';
import { requestVSCodeTrustReview, vscodeTrustReviewSchema } from '@openchamber/ui/apps/vscodeTrustReview';
import { requestMessageFocus } from '@openchamber/ui/lib/router/messageFocus';
import { hostViewerStateSchema, reportHostViewerState } from '@openchamber/ui/lib/surfaceAttention';
import { useUIStore } from '@openchamber/ui/stores/useUIStore';
import { z } from 'zod';
import { onCommand } from './api/bridge';

const runOverviewSchema = z.object({ runKey: z.string().min(1).nullable() });

export function registerSessionNavigation(): void {
  onCommand('openSession', (payload) => {
    const navigation = vscodeSessionNavigationSchema.safeParse(payload);
    if (navigation.success) applyVSCodeSessionNavigation(navigation.data);
  });

  onCommand('focusSessionMessage', (payload) => {
    const navigation = vscodeSessionNavigationSchema.safeParse(payload);
    if (navigation.success && navigation.data.messageId) {
      requestMessageFocus(navigation.data.sessionId, navigation.data.messageId);
    }
  });

  onCommand('openRunOverview', (payload) => {
    const parsed = runOverviewSchema.safeParse(payload);
    if (parsed.success) useUIStore.getState().setRunOverviewKey(parsed.data.runKey);
  });

  onCommand('reviewOpenCodeTrust', (payload) => {
    const review = vscodeTrustReviewSchema.safeParse(payload);
    if (review.success) requestVSCodeTrustReview(review.data);
  });

  onCommand('viewerStateChanged', (payload) => {
    const parsed = hostViewerStateSchema.safeParse(payload);
    if (parsed.success) reportHostViewerState(parsed.data);
  });
}
