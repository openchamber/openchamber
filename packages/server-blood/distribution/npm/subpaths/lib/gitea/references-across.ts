import { createHash } from 'node:crypto';
import { binding } from '../../native.js';
import { mapLimited } from '../shared/map-limited.js';
import type { AcrossInput, CandidateService, CandidatePage, CandidateOptions } from '../../../contracts/lib/gitea/references-across.js';
export type * from '../../../contracts/lib/gitea/references-across.js';
type Api = typeof import('../../../contracts/lib/gitea/references-across.js');
type Options = Parameters<Api['readReferencesAcross']>[0];
type Trusted = Parameters<Options['resolveService']>[0];
type Raw = CandidatePage['entries'][number]['raw'];
type List = { directory: string; done: boolean; context: AcrossInput['contexts'][number]; trusted?: Trusted;
  service?: CandidateService; status: string | null };
type Frame = { lists: List[]; picked: { list: List; raw: Raw; page: CandidatePage; number: number }[] };
type Item = ReturnType<Api['pullReference'] | Api['issueReference']>;
type PageRequest = { key: string; options: CandidateOptions };
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
function decode(cursor: string) {
  const buffer = Buffer.from(cursor, 'base64url');
  if (buffer.toString('base64url') !== cursor) return null;
  try { return JSON.parse(buffer.toString()); } catch { return null; }
}
export const readReferencesAcrossRequest = binding<Api['readReferencesAcrossRequest']>('forges.acrossRequest');
export const readFailure = binding<Api['readFailure']>('forges.acrossFailure');
const reference = binding<<P extends boolean>(...args: [...Parameters<Api['pullReference']>, P]) =>
  ReturnType<P extends true ? Api['pullReference'] : Api['issueReference']>>('forges.acrossReference');
export const issueReference: Api['issueReference'] = (raw, repo, dir) => reference(raw, repo, dir, false);
export const pullReference: Api['pullReference'] = (raw, repo, dir) => reference(raw, repo, dir, true);
const start = binding<(input: AcrossInput, provider: string, digest: typeof hash, parse: typeof decode) => Frame>('forges.acrossStart');
const pageRequest = binding<(frame: Frame, row: List, loaded?: CandidatePage) => PageRequest | false | null>('forges.acrossPage');
const next = binding<(frame: Frame) => List[] | null>('forges.acrossNext');
const fail = binding<(row: List, cause: ReturnType<Api['readFailure']>) => string | null>('forges.acrossError');
const finish = binding<(frame: Frame, directories: string[], items: Item[]) =>
  Awaited<ReturnType<Api['readReferencesAcross']>>>('forges.acrossFinish');
const pages = new Map<string, { at: number; value: CandidatePage }>();
export const resetReferencePageCache = () => pages.clear();
async function load(service: CandidateService, directory: string, { key, options }: PageRequest) {
  const at = Date.now();
  const cached = pages.get(key);
  if (cached && at - cached.at < 30_000) return cached.value;
  const value = await service.listReferenceCandidates(directory, options);
  pages.delete(key);
  pages.set(key, { at, value });
  while (pages.size > 400) {
    const first = pages.keys().next();
    if (first.done) break;
    pages.delete(first.value);
  }
  return value;
}
export const readReferencesAcross: Api['readReferencesAcross'] = async ({ input, providerId, validateReadContext, resolveService, onFolderFailure }) => {
  const frame = start(input, providerId, hash, decode);
  const services = new Map<string, Promise<CandidateService>>();
  async function notify(list: List, error: Parameters<Api['readFailure']>[0]) {
    const info = readFailure(error);
    const status = fail(list, info);
    if (!status) return;
    if (status === 'error') console.error(`Failed to search ${providerId} references across repositories:`, {
      status: info.upstreamStatus, code: info.code || null, name: info.name ?? null,
    });
    await onFolderFailure?.(error, list.trusted ?? list.context);
  }
  await mapLimited(frame.lists.filter(row => !row.done), 4, async row => {
    if (!row) return;
    try {
      const trusted = await validateReadContext({ ...row.context, provider: providerId });
      if (!trusted) {
        row.status = 'invalid-context';
        row.done = true;
        return;
      }
      row.trusted = trusted;
      const key = JSON.stringify([trusted.instance, trusted.accountId]);
      let service = services.get(key);
      if (!service) {
        service = resolveService(trusted);
        services.set(key, service);
      }
      row.service = await service;
    } catch (error) { await notify(row, error); }
  });
  for (;;) {
    const waiting = next(frame);
    if (!waiting) break;
    const filled = await mapLimited(waiting, 4, async row => {
      if (!row?.service) return true;
      let request = pageRequest(frame, row);
      while (request) {
        let page;
        try { page = await load(row.service, row.directory, request); }
        catch (error) { await notify(row, error); return true; }
        request = pageRequest(frame, row, page);
      }
      return request !== false;
    });
    if (filled.includes(false)) break;
  }
  const items = await mapLimited(frame.picked, 4, async selection => {
    if (!selection) return null;
    const { list, page, number } = selection;
    if (input.kind !== 'pull') return issueReference(selection.raw, page.repo, list.directory);
    let raw = selection.raw;
    if (page.needsDetail) {
      if (!list.service || !list.trusted) return null;
      try { raw = await list.service.readPullDetail(page.repo, number); }
      catch (error) {
        if (readFailure(error).upstreamStatus !== 404) await notify(list, error);
        return null;
      }
    }
    return pullReference(raw, page.repo, list.directory);
  });
  return finish(frame, input.directories, items.filter(item => item !== null));
};
