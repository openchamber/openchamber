import { binding } from '../../native.js';
import { OpenChamberControlError, controlErrorFields } from '../openchamber-control/error.js';
import { isPlainObject, isString } from '../shared/guards.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { ANSWER_AAD, DOCUMENT_AAD, deriveShareSecrets, fromBase64Url, importEncKey, openJson, sealJson, toBase64Url } from './crypto.js';
import { parseShareLink, ShareLinkError } from './received-link.js';
import { readReceivedDocument, receivedPageId } from './received-store.js';
import { isAccountPage } from './account-inbox.js';
import { accountEnterpriseRefusal } from './account-client.js';
import type { JsonValue } from './contracts.js';
import type { ReceivedPage } from '../../../contracts/lib/share-pages/received-store.js';
import type { ViewerStateReply } from '../../../contracts/lib/share-pages/relay-client.js';
import type { createReceivedPagesRuntime as Create } from '../../../contracts/lib/share-pages/received-runtime.js';

type View = Awaited<ReturnType<ReturnType<typeof Create>['get']>>;
const present = binding<(page: ReceivedPage, account: boolean, now: () => number) => View>('account.receivedView');
const update = binding<(page: ReceivedPage, state: ViewerStateReply['state']) => void>('account.receivedState');
const input = binding<(summary: string, exact: boolean, data: JsonValue) => { summary: string; data: JsonValue } | string | null>('account.receivedAnswer');
const refusal = binding<(page: ReceivedPage, account: boolean) => string | null>('account.receivedRefusal');
const denied = () => new OpenChamberControlError(
  'Opening shared pages is not available in enterprise mode without a relay the policy allows.', 403, { code: 'enterprise_mode' });
const missing = () => new OpenChamberControlError('No such shared page', 404);
const expired = (status: string) => new OpenChamberControlError(`The page no longer takes an answer (${status})`, 409, { code: `page_${status}` });
async function request<T>(run: () => Promise<T>, account = false) {
  try { return await run(); }
  catch (error) {
    if (account && error instanceof OpenChamberControlError) throw error;
    throw new OpenChamberControlError(`Could not reach the share relay: ${controlErrorFields(error)?.message ?? 'unknown error'}`, 502);
  }
}
export const createReceivedPagesRuntime: typeof Create = ({
  crypto, store, relay, isAvailable, isEnterpriseMode, allowedBases, broadcast = () => undefined, inbox = null, now = Date.now, logger = console,
}) => {
  const serialize = createKeyedSerializer<string | undefined>();
  const view = (page: ReceivedPage) => present(page, isAccountPage(page), now);
  const available = () => { if (!isAvailable()) throw denied(); };
  function announce(receivedId: string) {
    try { broadcast({ type: 'openchamber:received-page', properties: { receivedId } }); }
    catch (error) { logger.warn('[received-pages] broadcast failed:', controlErrorFields(error)?.message ?? error); }
  }
  async function save(page: ReceivedPage) {
    page.updatedAt = now();
    await store.save(page);
    announce(page.id);
  }
  async function find(id: string | undefined) {
    available();
    if (!isString(id) || !/^r[pa]_[0-9a-f]{32}$/.test(id)) throw missing();
    const page = await store.get(id);
    if (!page) throw missing();
    if (isAccountPage(page)) {
      if (isEnterpriseMode()) throw accountEnterpriseRefusal();
      if (!inbox || !inbox.serves(await inbox.serving(), page)) throw missing();
    }
    if (isEnterpriseMode() && !(await allowedBases()).includes(page.base)) throw denied();
    return page;
  }
  return {
    config: async () => isAvailable() ? { available: true, bases: await allowedBases() } : { available: false, bases: [] },
    async register(raw) {
      available();
      let link;
      try { link = parseShareLink(raw, await allowedBases()); }
      catch (error) {
        if (!(error instanceof ShareLinkError)) throw error;
        if (error.code === 'link_not_allowed' && isEnterpriseMode()) throw denied();
        throw new OpenChamberControlError(error.message, 400, { code: error.code });
      }
      const id = receivedPageId(crypto, link.base, link.shareId);
      return serialize(id, async () => {
        const page: ReceivedPage = await store.get(id) ?? {
          version: 1, id, ...link, secrets: null, createdAt: now(), updatedAt: now(), status: 'open', kind: null,
          wantsAnswer: false, expiresAt: null, attemptsLeft: null, title: null, source: null, answer: null,
        };
        if (isAccountPage(page)) throw new OpenChamberControlError('This is not a share link', 400, { code: 'invalid_link' });
        if (!page.secrets) page.linkKey = link.linkKey;
        await save(page);
        return view(page);
      });
    },
    async refreshStatus(id) {
      const page = await find(id);
      if (isAccountPage(page)) {
        await inbox?.sync(page.account.ownAccountId);
        return view(page);
      }
      return serialize(id, async () => {
        if (!page.answer) {
          await request(async () => update(page, (await relay.status(page.base, page.shareId)).state));
          await save(page);
        }
        return view(page);
      });
    },
    get: async id => view(await find(id)),
    async list() {
      available();
      const bases = isEnterpriseMode() ? await allowedBases() : null;
      const serving = inbox ? await inbox.serving() : new Set<string>();
      const pages = (await store.list())
        .filter(page => isAccountPage(page) ? inbox?.serves(serving, page) : !bases || bases.includes(page.base))
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(page => {
          const { source: _source, answer, ...summary } = view(page);
          return { ...summary, createdAt: page.createdAt, answer: answer ? { summary: answer.summary, submittedAt: answer.submittedAt } : null };
        });
      return { pages };
    },
    setArchived: (id, archived) => serialize(id, async () => {
      const page = await find(id);
      if ((page.archivedAt != null) !== archived) {
        await store.save(page, { archivedAt: archived ? now() : null });
        announce(page.id);
      }
      return { archived };
    }),
    async document(id) {
      const page = await find(id);
      const html = page.secrets || isAccountPage(page) ? await store.readDocument(page.id) : null;
      if (html === null) throw new OpenChamberControlError('The page has not been opened yet', 404);
      return { html };
    },
    async open(id, pin) {
      if (!isString(pin) || !/^\d{6}$/.test(pin)) throw new OpenChamberControlError('pin must be six digits', 400);
      const page = await find(id);
      return serialize(id, async () => {
        if (page.secrets || isAccountPage(page)) return view(page);
        const secrets = await deriveShareSecrets(fromBase64Url(page.linkKey), pin);
        const auth = toBase64Url(secrets.auth);
        const opened = await request(() => relay.open(page.base, page.shareId, auth));
        if (!opened.ok) {
          update(page, opened.state);
          await save(page);
          return { ...view(page), pinRejected: opened.state.error === 'wrong-pin' };
        }
        let document;
        try { document = readReceivedDocument(await openJson(await importEncKey(secrets.enc), opened.blob, DOCUMENT_AAD)); }
        catch { throw new OpenChamberControlError('The page could not be decrypted', 502); }
        await store.saveDocument(page.id, document.html);
        Object.assign(page, { secrets: { auth, enc: toBase64Url(secrets.enc) }, status: 'open', attemptsLeft: null,
          title: document.title, source: document.source });
        await save(page);
        return view(page);
      });
    },
    async answer(id, raw) {
      const page = await find(id);
      const fields: { summary?: string; data?: JsonValue } = Object(raw);
      const value = input(isString(fields.summary) ? fields.summary : '', isAccountPage(page), isPlainObject(raw) ? fields.data ?? null : null);
      if (isString(value)) throw new OpenChamberControlError(value, 400);
      if (!value) throw new OpenChamberControlError('The answer is larger than the 16000 characters a shared page takes', 413);
      return serialize(id, async () => {
        const reason = refusal(page, isAccountPage(page));
        if (reason) throw new OpenChamberControlError(reason, 409);
        let submittedAt;
        if (isAccountPage(page)) {
          if (!inbox) throw new OpenChamberControlError('This server cannot answer pages sent to an account', 503);
          if (page.expiresAt !== null && now() >= page.expiresAt) throw expired('expired');
          const answer = { ...value, submittedAt: now() };
          submittedAt = answer.submittedAt;
          const sent = await request(() => inbox.answer(page, answer), true);
          if (!sent.ok) {
            page.status = sent.status;
            await save(page);
            throw expired(sent.status);
          }
        } else {
          if (!page.secrets) throw new OpenChamberControlError('Open the page with its PIN first', 409);
          const { auth, enc } = page.secrets;
          submittedAt = now();
          const sealed = await sealJson(await importEncKey(fromBase64Url(enc)), { v: 1, data: value.data, summary: value.summary, submittedAt }, ANSWER_AAD);
          const sent = await request(() => relay.answer(page.base, page.shareId, auth, toBase64Url(sealed)));
          if (!sent.ok) {
            if (![409, 410, 423].includes(sent.httpStatus)) throw new OpenChamberControlError(`The share relay refused the answer (${sent.httpStatus})`, 502);
            update(page, sent.state);
            await save(page);
            throw expired(page.status);
          }
        }
        page.answer = { ...value, submittedAt };
        page.status = 'answered';
        await save(page);
        return view(page);
      });
    },
  };
};
