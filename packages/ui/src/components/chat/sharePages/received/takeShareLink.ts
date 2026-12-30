import { openReceivedPage, refreshReceivedPage, registerReceivedPage, type ReceivedPage } from '@/lib/received-pages/api';
import { withoutShareLinkKeys, type FoundShareLink } from '@/lib/received-pages/link';
import { captureRuntimeInstance } from '@/lib/runtime-switch';

import { composerReferenceKey, type ComposerReference } from '../../composer/composerReferences';
import { referencesLinkedIn } from '../../composer/referenceLinks';

import { unopenedPageAgentText } from './pageText';

type SharedPageReference = Extract<ComposerReference, { kind: 'shared-page' }>;

type Registration = { page: ReceivedPage; pinFailed?: boolean };
const registrations = new WeakMap<SharedPageReference, Promise<Registration>>();

export async function registerInvitation({ url, pin }: FoundShareLink): Promise<Registration> {
  const current = captureRuntimeInstance();
  const page = await registerReceivedPage(url);
  if (!pin || page.opened || page.status !== 'open' || !current()) return { page };
  try {
    const checked = await refreshReceivedPage(page.receivedId);
    if (checked.opened || checked.status !== 'open' || !current()) return { page: checked };
    return { page: await openReceivedPage(page.receivedId, pin) };
  } catch {
    return { page, pinFailed: true };
  }
}

export function takeShareLink(link: FoundShareLink): SharedPageReference {
  const shareKey = `${link.host}/${link.shareId}`;
  const registration = registerInvitation(link);
  registration.catch(() => undefined);
  const reference: SharedPageReference = {
    kind: 'shared-page',
    link: withoutShareLinkKeys(link.url),
    shareKey,
    receivedId: null,
    host: link.host,
    title: null,
    opened: false,
    contextText: unopenedPageAgentText(link.host),
  };
  registrations.set(reference, registration);
  return reference;
}

export function readShareLinkRegistration(reference: SharedPageReference): Promise<Registration> | null {
  return registrations.get(reference) ?? null;
}

export function sharedPageReady(reference: SharedPageReference) {
  return Boolean(reference.receivedId && reference.opened && reference.contextText.trim()
    && reference.contextText !== unopenedPageAgentText(reference.host));
}

export function blockedSharedPage(text: string, references: readonly ComposerReference[]): string | null {
  const pending = references.filter((reference) => reference.kind === 'shared-page' && !sharedPageReady(reference));
  const first = referencesLinkedIn(text, pending)[0];
  return first ? composerReferenceKey(first) : null;
}
