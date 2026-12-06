import { fromBase64Url } from '../bytes.ts';
import type { JsonValue } from '../json.ts';
import { pageContextDigest, pageAnswerMessage, openPageDocument, parsePageContext, sealPageAnswer, unwrapPageKey, verifyPageManifest, type PageContext } from '../page.ts';
import type { VerifiedContact } from '../people.ts';
import type { PageIdentity } from '../keys/runtime.ts';
import { fetchPageShare, postPageAnswer, type PageEndpoint, type PageGone, type PageShare, type SignedPageAnswer } from './relay.ts';

export class PageRefusedError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'PageRefusedError';
  }
}

const refuse = (reason: string): never => {
  throw new PageRefusedError(reason);
};

const sameBytes = (left: Uint8Array, right: Uint8Array) => left.length === right.length && left.every((byte, index) => byte === right[index]);

export type OpenedPage = {
  context: PageContext;
  contextBytes: Uint8Array;
  manifest: Uint8Array;
  pageKey: Uint8Array;
  document: JsonValue;
};

export type ReceivedPageKeys = { contextBytes: Uint8Array; manifest: Uint8Array; pageKey: Uint8Array };

export const openReceivedPage = async ({ share, shareId, fromAccountId, identity, sender }: {
  share: PageShare; shareId: string; fromAccountId: string; identity: PageIdentity; sender: VerifiedContact;
}): Promise<OpenedPage> => {
  let context: PageContext;
  try {
    context = parsePageContext(share.manifest.context);
  } catch {
    return refuse('its context is not canonical');
  }
  const ctx = await pageContextDigest(share.manifest.context);
  if (context.shareId !== shareId) refuse('its context names another share');
  if (context.to.accountId !== identity.credential.accountId || context.to.root !== identity.root) refuse('it is addressed to another account');
  if (context.from.accountId !== fromAccountId || share.fromAccountId !== fromAccountId || share.manifest.deviceId !== context.from.deviceId) refuse('its sender does not match');
  if (!sameBytes(ctx, share.manifest.digest)) refuse('its context digest does not match');
  if (sender.accountId !== fromAccountId || sender.root !== context.from.root) refuse('the sender root does not match their keys');
  const device = sender.devices.find((candidate) => candidate.id === context.from.deviceId) ?? refuse('the sending device is not active in their keys');
  try {
    const manifest = await verifyPageManifest(fromBase64Url(device.signPub), ctx, share.document, share.manifest.signature);
    const pageKey = await unwrapPageKey({ wrap: share.wrap, context, ctx, incarnation: identity.incarnation, deviceId: identity.deviceId, recipient: identity.keys });
    const document = await openPageDocument(pageKey, ctx, share.document);
    return { context, contextBytes: share.manifest.context, manifest, pageKey, document };
  } catch (error) {
    return refuse(error instanceof Error ? error.message : 'it did not open');
  }
};

export const receivePage = async <Sender extends { contact: VerifiedContact }>({ relay, identity, shareId, fromAccountId, checkSender }: {
  relay: PageEndpoint; identity: PageIdentity; shareId: string; fromAccountId: string; checkSender: (accountId: string) => Promise<Sender>;
}): Promise<PageGone | { gone: null; opened: OpenedPage; sender: Sender }> => {
  const share = await fetchPageShare(relay, shareId);
  if ('gone' in share) return share;
  const sender = await checkSender(fromAccountId);
  return { gone: null, opened: await openReceivedPage({ share, shareId, fromAccountId, identity, sender: sender.contact }), sender };
};

export const signPageReply = async (identity: PageIdentity, page: ReceivedPageKeys, answer: { data: JsonValue; summary: string; submittedAt: number }): Promise<SignedPageAnswer> => {
  const ctx = await pageContextDigest(page.contextBytes);
  const blob = await sealPageAnswer(page.pageKey, ctx, identity.deviceId, { v: 1, ...answer });
  const signature = await identity.keys.sign(await pageAnswerMessage(page.manifest, identity.deviceId, blob));
  return { answer: blob, signature, deviceId: identity.deviceId };
};

export const answerReceivedPage = async (relay: PageEndpoint, identity: PageIdentity, shareId: string, page: ReceivedPageKeys, answer: { data: JsonValue; summary: string; submittedAt: number }) => (
  postPageAnswer(relay, shareId, await signPageReply(identity, page, answer))
);
