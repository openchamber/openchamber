import { z } from 'zod';
import { binding } from '../../native.js';
import { WINDOW_PLACEHOLDER_KEY } from '../../isolated-start.js';
import { SpaceError } from './errors.js';
import { addressThroughWindow } from './host-catalog.js';
import { tail } from './exec-http.js';
import { transferValue } from './code-transfer.js';
import {
  IMAGE_ONLY_PATH, IMAGE_SH, LEGACY_SPACE_OPENCODE_CONFIG_PATH, spaceOpenCodeConfigDirectory,
  spaceOpenCodeConfigPath, spaceWindowUrl,
} from './layout.js';
import type * as Api from '../../../contracts/lib/spaces/space-opencode.js';
import type { InsideRequest, InsideResponse } from '../upstreams/forwarder.js';
export { START_CONFIG_VARIABLE, WINDOW_PLACEHOLDER_KEY, isStartConfig } from '../../isolated-start.js';
export type {
  ProviderSettings, SpaceLoginValue, ProviderConfigEntry, ProviderConfig, SpaceOpenCodeOptions, ExportedChat, ArchivedChatInfo,
} from '../../../contracts/lib/spaces/space-opencode.js';

type Config = typeof Api.buildProviderConfig;
type Login = Parameters<typeof Api.loginGrantOf>[1];
const config = binding<(...args: [...Required<Parameters<Config>>, typeof spaceWindowUrl, typeof addressThroughWindow, string]) =>
  Api.ProviderConfig>('isolated.providerConfig');
const start = binding<(ids: string[], url: typeof spaceWindowUrl, placeholder: string) => string | null>('isolated.startConfig');
export const buildProviderConfig: Config = (grants, custom = new Map(), catalog = new Map()) =>
  config(grants, custom, catalog, spaceWindowUrl, addressThroughWindow, WINDOW_PLACEHOLDER_KEY);
export const buildStartConfig = (ids: string[]) => start(ids, spaceWindowUrl, WINDOW_PLACEHOLDER_KEY);

const endpoint = z.string().min(1).optional();
const copilot = z.object({ apiEndpoint: endpoint, enterpriseUrl: endpoint });
function upstream(metadata: unknown) {
  const parsed = copilot.safeParse(metadata).data;
  if (parsed?.apiEndpoint) return parsed.apiEndpoint;
  if (parsed?.enterpriseUrl) return `https://copilot-api.${parsed.enterpriseUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
  return 'https://api.githubcopilot.com';
}
const grant = binding<(provider: string, login: Login, resolve: typeof upstream) =>
  ReturnType<typeof Api.loginGrantOf>>('isolated.loginGrant');
const row = binding<(provider: string, login: Login, id: string, url: typeof spaceWindowUrl, placeholder: string, ctor: typeof SpaceError) =>
  ReturnType<typeof Api.buildLoginRow>>('isolated.loginRow');
export const LOGIN_PROVIDERS = ['openai', 'github-copilot'];
export const spaceLoginCredentialId = (provider: string | undefined) => `cred_openchamber_space_${provider}`;
export const loginGrantOf: typeof Api.loginGrantOf = (provider, login) => grant(provider, login, upstream);
export const loginEndOf = binding<typeof Api.loginEndOf>('isolated.loginEnd');
export const loginEnded: typeof Api.loginEnded = (provider, login, now) => {
  const end = loginEndOf(provider, login);
  return end !== null && end <= now;
};
export const buildLoginRow: typeof Api.buildLoginRow = (provider, login) =>
  row(provider, transferValue(login, 'methodID'), spaceLoginCredentialId(provider), spaceWindowUrl, WINDOW_PLACEHOLDER_KEY, SpaceError);

export const chatIdSchema = z.string().regex(/^ses_[A-Za-z0-9]{1,64}$/);
const count = z.number().nonnegative();
const instant = z.number().int().nonnegative();
const chat = z.object({
  info: z.object({
    id: chatIdSchema, parentID: chatIdSchema.optional(), projectID: z.string().min(1).max(256), cost: count,
    tokens: z.object({ input: count, output: count, reasoning: count, cache: z.object({ read: count, write: count }) }),
    outcome: z.enum(['succeeded', 'failed', 'interrupted']).optional(),
    time: z.object({ created: instant, updated: instant, idle: instant.optional() }), title: z.string().max(4096).optional(),
  }),
  messages: z.array(z.looseObject({ id: z.string().min(1), type: z.string().min(1) })),
});
const exported = z.object({ data: chat });
const deny = Object.freeze([Object.freeze({ action: '*', resource: '*', effect: 'deny' })]);
const archive = binding<(...args: [...Parameters<typeof Api.archivedChatOf>, typeof deny]) =>
  ReturnType<typeof Api.archivedChatOf>>('isolated.archiveChat');
export const archivedChatOf: typeof Api.archivedChatOf = (value, options) => archive(value, options, deny);

function readChat(response: InsideResponse, cap: number, timeout: number) {
  return new Promise<Buffer>((resolve, reject) => {
    const parts: Buffer[] = [];
    let bytes = 0;
    function fail(error: unknown) {
      clearTimeout(timer);
      response.destroy();
      reject(error);
    }
    const timer = setTimeout(() => fail(new SpaceError('chat_export_timed_out', `The chat did not come whole in ${timeout} ms`)), timeout);
    response.on('error', fail);
    response.on('data', (part: Buffer) => {
      bytes += part.length;
      if (bytes > cap) fail(new SpaceError('chat_too_large', `The chat is larger than ${cap} bytes`));
      else parts.push(part);
    });
    response.on('end', () => { clearTimeout(timer); resolve(Buffer.concat(parts)); });
  });
}

export const createSpaceOpenCode: typeof Api.createSpaceOpenCode = ({
  exec, requestInside, chatMaxBytes = 268435456, chatTimeoutMs = 300000,
}) => {
  async function send(spaceId: string, request: InsideRequest) {
    const headers = { accept: 'application/json', ...(request.body ? { 'content-type': 'application/json' } : {}) };
    const response = await requestInside(spaceId, { ...request, headers, timeoutMs: 30000 });
    response.resume();
    await new Promise<void>(resolve => {
      for (const event of ['end', 'close', 'error']) response.on(event, resolve);
    });
    return response.statusCode;
  }
  async function removeLogin(spaceId: string, provider: string | undefined) {
    for (const id of [spaceLoginCredentialId(provider), 'cred_openchamber_space']) {
      const status = await send(spaceId, { method: 'DELETE', path: `/api/credential/${id}` });
      if (![200, 204, 404].includes(status)) throw new SpaceError('space_setup_failed',
        `Could not remove the ${provider} login row inside the space: OpenCode answered ${status}`);
    }
  }
  return {
    removeLogin,
    async writeLogin(spaceId, provider, login) {
      await removeLogin(spaceId, provider);
      const body = JSON.stringify(buildLoginRow(provider, login));
      const status = await send(spaceId, { method: 'POST', path: '/api/credential', body });
      if (status !== 200) throw new SpaceError('space_setup_failed', `Could not write the login row inside the space: OpenCode answered ${status}`);
    },
    async writeProviderConfig(spaceId, grants, custom, catalog) {
      const stdin = `${JSON.stringify(buildProviderConfig(grants, custom, catalog), null, 2)}\n`;
      const file = spaceOpenCodeConfigPath(spaceId);
      const script = `${IMAGE_ONLY_PATH} mkdir -p ${spaceOpenCodeConfigDirectory(spaceId)} && cat > ${file}.new && mv ${file}.new ${file} && rm -f ${LEGACY_SPACE_OPENCODE_CONFIG_PATH}`;
      const result = await exec(spaceId, [IMAGE_SH, '-c', script], { stdin });
      if (result.code !== 0) throw new SpaceError('space_setup_failed',
        `Could not write the provider configuration inside the space: ${tail(result.stderr) || `exit code ${result.code}`}`);
    },
    async exportChat(spaceId, chatId) {
      const id = chatIdSchema.parse(chatId);
      const response = await requestInside(spaceId, {
        path: `/api/experimental/session/${id}/export`, headers: { accept: 'application/json' }, timeoutMs: chatTimeoutMs,
      });
      if (response.statusCode !== 200) {
        response.resume();
        throw new SpaceError('chat_export_failed', `The space answered ${response.statusCode} for chat ${id}`);
      }
      const body = await readChat(response, chatMaxBytes, chatTimeoutMs);
      let data;
      try { data = exported.safeParse(JSON.parse(body.toString('utf8'))).data?.data; }
      catch { data = undefined; }
      if (data?.info.id !== id) throw new SpaceError('chat_export_failed', `The space did not give chat ${id} whole`);
      return data;
    },
  };
};
