export interface SyntheticConflictError {
  status?: number;
  statusCode?: number;
  _tag?: string;
}

export type SyntheticConflictEvent =
  | { stage: 'reconcile'; messageId: string; at: number }
  | { stage: 'reconciled'; messageId: string; at: number }
  | { stage: 'rotate'; previousMessageId: string; messageId: string; at: number }
  | { stage: 'unresolved'; messageId: string; rotated: boolean; at: number };

export type SyntheticDeliveryOutcome = 'delivered' | 'reconciled' | 'recovered' | 'aborted';

export interface SyntheticDeliveryOptions {
  send: (messageId: string) => Promise<void | false>;
  isCurrent?: (() => boolean) | undefined;
  rotateId?: ((conflictingId: string) => Promise<string | null>) | undefined;
  onConflict?: ((event: SyntheticConflictEvent) => void) | undefined;
  now?: (() => number) | undefined;
}

export interface SyntheticConflictContext {
  sessionID: string;
  entityId?: string | undefined;
}

export const isSyntheticConflictError = (value: unknown): value is SyntheticConflictError =>
  value !== null
  && (typeof value === 'object' || typeof value === 'function')
  && (
    ('status' in value && value.status === 409)
    || ('statusCode' in value && value.statusCode === 409)
    || ('_tag' in value && value._tag === 'ConflictError')
  );

export const formatSyntheticConflictWarning = (
  scope: string,
  { sessionID, entityId }: SyntheticConflictContext,
  event: SyntheticConflictEvent,
): string => {
  const details = [
    entityId ? `entityId=${entityId}` : null,
    `sessionID=${sessionID}`,
    event.stage === 'rotate' ? `previousMessageID=${event.previousMessageId}` : null,
    `messageID=${event.messageId}`,
    'status=409',
    `at=${new Date(event.at).toISOString()}`,
  ].filter((part): part is string => part !== null).join(' ');

  if (event.stage === 'reconcile') {
    return `[${scope}] synthetic delivery hit HTTP 409; retrying same message ID to reconcile (${details})`;
  }
  if (event.stage === 'reconciled') {
    return `[${scope}] synthetic delivery reconciled after HTTP 409 (${details})`;
  }
  if (event.stage === 'rotate') {
    return `[${scope}] synthetic delivery confirmed HTTP 409 ID conflict; rotating message ID (${details})`;
  }
  const suffix = event.rotated ? ' after ID rotation' : '';
  return `[${scope}] synthetic delivery remained in HTTP 409 conflict${suffix} (${details})`;
};

export async function sendSyntheticWithConflictRecovery(
  messageId: string,
  { send, isCurrent, rotateId, onConflict, now = Date.now }: SyntheticDeliveryOptions,
): Promise<SyntheticDeliveryOutcome> {
  try {
    if (await send(messageId) === false) return 'aborted';
    return 'delivered';
  } catch (firstError) {
    if (!isSyntheticConflictError(firstError)) throw firstError;
    if (isCurrent && !isCurrent()) return 'aborted';
    onConflict?.({ stage: 'reconcile', messageId, at: now() });
  }

  try {
    if (await send(messageId) === false) return 'aborted';
    onConflict?.({ stage: 'reconciled', messageId, at: now() });
    return 'reconciled';
  } catch (secondError) {
    if (!isSyntheticConflictError(secondError)) throw secondError;
    if (isCurrent && !isCurrent()) return 'aborted';
    if (!rotateId) {
      onConflict?.({ stage: 'unresolved', messageId, rotated: false, at: now() });
      throw secondError;
    }
    const replacementId = await rotateId(messageId);
    if (!replacementId || (isCurrent && !isCurrent())) return 'aborted';
    onConflict?.({ stage: 'rotate', previousMessageId: messageId, messageId: replacementId, at: now() });
    try {
      if (await send(replacementId) === false) return 'aborted';
      return 'recovered';
    } catch (thirdError) {
      if (isSyntheticConflictError(thirdError)) {
        onConflict?.({ stage: 'unresolved', messageId: replacementId, rotated: true, at: now() });
      }
      throw thirdError;
    }
  }
}
