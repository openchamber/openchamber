import { request as https, type RequestOptions } from 'node:https';
import type { TcpNetConnectOpts } from 'node:net';
import { isAllowedInstallHost, resolveInstallAddresses } from './lib/guests/clone.js';
import type * as API from '../contracts/lib/guests/install.js';

export const archiveLimit = 20 * 1024 * 1024;
type Request = NonNullable<NonNullable<Parameters<typeof API.downloadZip>[1]>['request']>;
const pinned: Request = (url, target, limit) => new Promise((resolve, reject) => {
  const options: RequestOptions & Pick<TcpNetConnectOpts, 'autoSelectFamily'> = {
    method: 'GET', timeout: 60000, headers: { 'User-Agent': 'openchamber' }, autoSelectFamily: false,
    lookup: (_, flags, done) => flags?.all ? done(null, [{ address: target.address, family: target.family }])
      : done(null, target.address, target.family),
  };
  const req = https(new URL(url), options, response => {
    const status = response.statusCode ?? 0;
    const location = response.headers.location ?? null;
    function finish(body: Buffer | null) { resolve({ status, location, body }); }
    if (status >= 300 && status < 400) {
      response.resume();
      return finish(null);
    }
    const overflow = () => { response.destroy(); finish(null); };
    const length = Number(response.headers['content-length']);
    if (Number.isFinite(length) && length > limit) return overflow();
    const chunks: Buffer[] = [];
    let total = 0;
    response.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > limit) return overflow();
      chunks.push(chunk);
    });
    response.on('end', () => finish(Buffer.concat(chunks)));
    response.on('error', reject);
  });
  req.on('timeout', () => req.destroy(new Error('download timed out')));
  req.on('error', reject);
  req.end();
});
export const downloadZip: typeof API.downloadZip = async (url, { request = pinned, lookup } = {}) => {
  for (let redirects = 0; redirects <= 5; redirects++) {
    if (!URL.canParse(url)) return null;
    const target = new URL(url);
    if (target.protocol !== 'https:' || target.username || target.password || !isAllowedInstallHost(target.hostname)) return null;
    const addresses = await resolveInstallAddresses(target.hostname, lookup);
    if (!addresses) return null;
    let result: Awaited<ReturnType<Request>> | undefined;
    for (const address of addresses) {
      try { result = await request(url, address, archiveLimit); break; }
      catch { continue; }
    }
    if (!result || result.status < 200 || result.status >= 400) return null;
    if (result.status < 300) return result.body;
    if (!result.location) return null;
    url = new URL(result.location, target).href;
  }
  return null;
};
