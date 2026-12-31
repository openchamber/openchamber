import fs from 'node:fs/promises';
import os from 'node:os';
import express from 'express';
import * as sdk from '@openchamber/sdk';
import { guestStorageRequestSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';
import { binding } from '../../native.js';
import { themedLogoSvg } from '../../svg-color.js';
import { isPlainObject, isString } from '../shared/object-guards.js';
import { renderOauthCallbackPage } from '../shared/oauth-callback-page.js';
import { dropGuestTokens, forgetGuestAuth, getGuestAuth, guestAuthPersistPath, patchGuestAuth, readGuestAuthStore } from './auth-store.js';
import { readInstallFolders, readUploadFolders, registerGuestAvailabilityRoutes } from './availability-routes.js';
import { capabilityGrantSchema, recordGuestCapabilityGrants } from './capability-approval.js';
import { findInstalledGuest, hasGuestFrame, inspectGuestPackage, invalidateGuestCatalog, isGuestPanelId, lastLoadedGuestAt,
  listInstalledGuests, noteGuestPackageChanged, resolveGuestServedFile, toPublicGuest } from './catalog.js';
import { runGuestFileOperation } from './files.js';
import { createGuestFrameGrants } from './frame-grants.js';
import { sameCredentialTarget } from './grant-scope.js';
import { disconnectHostGuest, startHostGuestAuthorization, toGuestAuthResponse } from './host-session.js';
import { injectGuestDocumentStyles } from './html-styles.js';
import { injectGuestAssetTokens, parseGuestUrlToken } from './html-tokens.js';
import { registerInlineWidgetRoutes } from './inline-widget-routes.js';
import { installGuest, installGuestFromZipBuffer, parseInstallRequest, uninstallGuest } from './install.js';
import { guestMarks } from './marks.js';
import { isMentionGuest, resolveGuestMention, searchGuestMentions } from './mentions.js';
import { consumeGuestAuthorization, GuestOAuthError, guestRedirectUri, saveGuestAccessToken, saveGuestOAuthClient,
  startGuestAuthorization, takeUsableGuestAuth, toolLinkSettingsOf, toPublicGuestAuth } from './oauth.js';
import { guestPluginOptionsPersistPath } from './opencode-plugin-options.js';
import { registerGuestOpenCodePluginRoutes } from './opencode-plugin-routes.js';
import { resolveOpenCodePluginFolder } from './opencode-plugin.js';
import { createGuestPackageWatch } from './package-watch.js';
import { extensionsPersistPath, readExtensionStore } from './persist.js';
import { registerGuestPushedStateRoutes } from './pushed-state-routes.js';
import { proxyGuestRequest } from './request.js';
import { registerGuestServiceTransferRoute, sendServiceRequestFailure, withRequesterLocale } from './service-transfer-routes.js';
import { getServiceFailure, getServiceStatus, GuestServiceError, proxyGuestServiceRequest, setServiceSocketOverride,
  stopGuestService } from './service.js';
import { registerExtensionSettingsRoute } from './settings-routes.js';
import { runGuestStorage } from './storage.js';
import { registerGuestUpdateRoutes } from './update-routes.js';
import { withGuestUpdate } from './updates.js';
import { guestUploadMaxBytes, readGuestUploadBody } from './upload.js';
import { registerGuestWorkflowReads } from './workflow-reads.js';
import type { QueryValue, Request, Response } from '../shared/http-contracts.js';
import type { InstalledGuest } from '../../../contracts/lib/guests/catalog.js';
import type { JsonValue } from '../../../contracts/lib/guests/contracts.js';
import type * as API from '../../../contracts/lib/guests/routes.js';
export type { GuestDeactivation, GuestRoutesOptions } from '../../../contracts/lib/guests/routes.js';

export const requestOrigin = binding<typeof API.requestOrigin>('spaces.requestOrigin');
const text = (max: number) => z.string().trim().min(1).max(max);
const client = z.object({ clientId: text(400), clientSecret: text(400).optional() });
const access = z.object({ token: text(800), username: z.string().trim().max(200).optional() });
const outgoing = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']), path: z.string().trim().min(1).refine(sdk.isGuestRequestPath),
  query: z.record(z.string().min(1).max(128), z.string().max(2000)).optional(), body: z.string().max(64000).optional(),
});
const serviceCall = outgoing.extend({ viewerId: z.string().min(1).max(128).optional() });
const fileCall = z.object({
  op: z.enum(['read', 'write', 'list', 'stat']), path: z.string().min(1).max(sdk.GUEST_FILE_PATH_MAX),
  content: z.string().max(sdk.GUEST_FILE_CONTENT_MAX).optional(),
}).refine(value => value.op !== 'write' || value.content !== undefined, { path: ['content'] });
const generation = z.object({
  prompt: text(sdk.GUEST_GENERATE_PROMPT_MAX), system: text(sdk.GUEST_GENERATE_SYSTEM_MAX).optional(),
  maxOutputTokens: z.number().int().min(1).max(sdk.GUEST_GENERATE_OUTPUT_TOKENS_MAX).optional(),
});
const socket = z.object({
  id: z.string().trim().regex(/^[a-z][a-z0-9-]*$/).max(64),
  path: z.union([text(512).refine(value => !value.includes('\0')), z.literal(''), z.null()]).optional(),
});
const address = z.string().regex(/^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$/);
const string = z.string().catch('');
const search = z.object({ query: string, directory: string }).catch({ query: '', directory: '' });
const picked = z.object({ id: string }).catch({ id: '' });
const statusCode = z.object({ statusCode: z.coerce.number() });
const labelled = z.object({ code: z.string().optional().catch(undefined), name: z.string().optional().catch(undefined) });
const wildcard = z.union([z.array(z.string()).transform(parts => parts.join('/')), z.string()]).catch('');
const panelIdleStopMs = 600000;
const messageOf = <Failure,>(error: Failure) => error instanceof Error ? error.message : error;
function kindOf<Failure>(error: Failure) {
  const { code, name } = labelled.safeParse(error).data ?? {};
  return code ?? name ?? 'error';
}
const missing = (res: Response) => res.status(404).json({ error: 'not-found' });
const invalid = (res: Response, error = 'invalid-request') => res.status(400).json({ error });
const refuse = (res: Response, error: GuestOAuthError, status = 400) => res.status(status).json({ error: error.code, message: error.message });
const disabled = ({ name }: InstalledGuest) => `${name} is disabled in Settings → Extensions.`;
function parameter({ query }: Request, key: string) {
  const value = query[key];
  return string.parse(Array.isArray(value) ? value[0] : value).trim();
}

export const settleGuestDeactivationListeners: typeof API.settleGuestDeactivationListeners = listeners => async event => {
  await Promise.all(listeners.map(async ({ name, listener }) => {
    try { await listener(event); } catch (error) { console.warn(`Failed to ${name}:`, messageOf(error)); }
  }));
};

type Handler = (req: Request, res: Response) => Promise<void | Response>;
type GuestHandler = (guest: InstalledGuest, req: Request, res: Response) => Promise<void | Response>;
const route = (action: string, run: Handler, quiet = false) => async (req: Request, res: Response) => {
  try { await run(req, res); }
  catch (error) {
    console.error(`Failed to ${action}:`, quiet ? kindOf(error) : error);
    res.status(500).json({ error: `Failed to ${action}` });
  }
};
function sendInstalled(res: Response, result: Awaited<ReturnType<typeof installGuest>>) {
  if (result.ok) return res.status(result.replaced ? 200 : 201).json({ guest: result.guest });
  const { code, required, capabilities, id, reason } = result;
  if (code === 'enterprise-mode') return res.status(403).json({ error: code, capabilities });
  const taken = code === 'id-taken' || code === 'already-installed';
  res.status(taken ? 409 : 400).json({
    error: code, ...(code === 'host-too-old' && required && { required }), ...(taken && id && { id }),
    ...(code === 'invalid-manifest' && reason && { reason: reason.slice(0, 1000) }),
  });
}

export const registerGuestRoutes: typeof API.registerGuestRoutes = (app, {
  openchamberDataDir, openchamberVersion, resolveGitBinaryForSpawn, gitAccounts, resolveOptionalProjectDirectory, getSmallModelService,
  onGuestDeactivated = () => undefined, onGuestActivated = () => undefined, onGuestsChanged = () => undefined,
  onPluginOptionsChanged = () => undefined, watchFolderInstalls = false, surfaceViewerHeaders = () => null, trackers = null,
  opencodePlugins = {
    delivery: () => 'file', readGlobalEntries: () => ({ path: '', targets: [] }),
    addGlobalEntry() { throw new Error('No global OpenCode config here.'); },
  },
  pluginSecretVault, marks = guestMarks, guestNotifier = null, workflowReads,
}) => {
  const persistPath = extensionsPersistPath(openchamberDataDir);
  const authPath = guestAuthPersistPath(openchamberDataDir);
  const grants = createGuestFrameGrants();
  const small = express.json({ limit: '16kb' });
  const medium = express.json({ limit: '80kb' });

  async function notify(what: string, run: () => void | Promise<void>) {
    try { await run(); } catch (error) { console.warn(`Failed to ${what}:`, messageOf(error)); }
  }
  function announce() {
    void notify('announce an extension change', onGuestsChanged);
    void watch?.sync();
  }
  async function activated(guestId: string) {
    await notify('apply an extension activation', () => onGuestActivated({ guestId }));
    announce();
  }
  async function deactivated(event: API.GuestDeactivation) {
    await notify('apply an extension deactivation', () => onGuestDeactivated(event));
    announce();
  }
  async function packageChanged(id: string) {
    noteGuestPackageChanged(persistPath, id);
    await stopGuestService(id);
    await activated(id);
  }
  async function folderChanged(path: string) {
    const root = await fs.realpath(path).catch(() => path);
    const before = lastLoadedGuestAt(root);
    const found = await inspectGuestPackage(root, { skipEngineCheck: true });
    if (!found.ok) return;
    const { id } = found.guest;
    if (before && before.id !== id) {
      await stopGuestService(before.id);
      await deactivated({ guestId: before.id, guestName: before.name });
    }
    invalidateGuestCatalog(persistPath);
    if ((await findInstalledGuest(id, persistPath))?.packageRoot === root) await packageChanged(id);
  }
  const watch = watchFolderInstalls ? createGuestPackageWatch({
    async listFolderInstalls() {
      const { paths, sources } = await readExtensionStore(persistPath);
      return paths.filter(path => (sources[path] ?? 'path') === 'path');
    },
    onChange(root) { void notify('reload a changed extension', () => folderChanged(root)); },
  }) : null;
  void watch?.sync();

  const loadGuest = async (id: string | undefined) => isGuestPanelId(id) ? findInstalledGuest(id, persistPath) : null;
  const guestRoute = (action: string, run: GuestHandler, quiet = false) => route(action, async (req, res) => {
    const guest = await loadGuest(req.params.id);
    return guest ? run(guest, req, res) : missing(res);
  }, quiet);
  const isDisabled = async ({ id }: InstalledGuest) => Boolean((await readExtensionStore(persistPath)).disabledGuests?.[id]);
  const authOf = async ({ integration, settings }: InstalledGuest, stored: Awaited<ReturnType<typeof getGuestAuth>>) =>
    toGuestAuthResponse(integration, stored, trackers, settings);
  async function answer(res: Response, id: string) {
    const guest = await loadGuest(id);
    return guest ? res.json({ guest: toPublicGuest(guest) }) : missing(res);
  }

  if (workflowReads) registerGuestWorkflowReads(app, { ...workflowReads, loadGuest });
  app.post('/api/guests/mentions/search', small, route('search extension mentions', async (req, res) => {
    const { query, directory } = search.parse(req.body);
    const guests = await listInstalledGuests({ persistPath });
    const cancel = new AbortController();
    res.on('close', () => { if (!res.writableEnded) cancel.abort(); });
    const groups = await searchGuestMentions({
      guests, persistPath, query: query.slice(0, 200), directory: directory || null, signal: cancel.signal,
    });
    if (!cancel.signal.aborted) res.json({ groups });
  }));
  registerGuestPushedStateRoutes(app, { persistPath, marks });
  registerInlineWidgetRoutes(app, { persistPath, loadGuest, panelIdleStopMs });
  app.post('/api/guests/:id/mentions/resolve', small, async (req, res) => {
    const { id } = picked.parse(req.body);
    if (!id) return invalid(res, 'BAD_REQUEST');
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest?.mentions || !guest.service || !isMentionGuest(guest)) return res.status(404).json({ error: 'NOT_FOUND' });
      const { service } = guest;
      res.json({ text: await resolveGuestMention({ guest: { ...guest, service }, id, persistPath }) });
    } catch (error) {
      console.warn(`[mentions] ${req.params.id}: reading a picked row failed (${labelled.safeParse(error).data?.code ?? 'error'})`);
      res.status(502).json({ error: 'MENTION_FAILED' });
    }
  });

  async function describePlugins(guests: InstalledGuest[]) {
    const delivery = opencodePlugins.delivery();
    const inGlobalConfig: string[] = [];
    const none = { delivery, globalConfigPath: null, inGlobalConfig };
    if (!guests.some(guest => guest.opencodePlugin)) return none;
    let entries: ReturnType<typeof opencodePlugins.readGlobalEntries>;
    try { entries = opencodePlugins.readGlobalEntries(); }
    catch (error) {
      console.warn('Could not read the global OpenCode config for the extension list:', messageOf(error));
      return none;
    }
    for (const { id, opencodePlugin, packageRoot } of guests) {
      const entry = opencodePlugin && sdk.resolveOpenCodePluginEntry(opencodePlugin);
      const directory = entry ? await resolveOpenCodePluginFolder(fs, packageRoot, entry) : null;
      if (directory && entries.targets.includes(directory)) inGlobalConfig.push(id);
    }
    return { delivery, globalConfigPath: entries.path, inGlobalConfig };
  }
  async function linkSettings(guests: InstalledGuest[]): Promise<Awaited<ReturnType<typeof readGuestAuthStore>>['guests']> {
    if (!guests.some(guest => sdk.guestToolLinkSettingIds(guest.tools).length)) return {};
    try { return (await readGuestAuthStore(authPath)).guests; }
    catch (error) {
      console.warn('Failed to read extension settings for card links:', messageOf(error));
      return {};
    }
  }
  app.get('/api/guests', route('list guests', async (_, res) => {
    const guests = await listInstalledGuests({ persistPath });
    const stored = await linkSettings(guests);
    res.json({
      guests: guests.map(guest => toPublicGuest(withGuestUpdate(guest, persistPath), toolLinkSettingsOf(stored[guest.id], guest))),
      opencodePlugins: await describePlugins(guests),
    });
  }));
  registerGuestOpenCodePluginRoutes(app, {
    pluginOptionsPath: guestPluginOptionsPersistPath(openchamberDataDir), pluginSecretVault, loadGuest, announce, onPluginOptionsChanged, opencodePlugins,
  });

  const failedInstall = 'install guest';
  app.post<JsonValue | undefined>('/api/guests', small, async (req, res) => route(failedInstall, async () => {
    const { body } = req;
    const fields = isPlainObject(body) ? body : {};
    const input = parseInstallRequest(body);
    if (!input) return invalid(res, isString(fields.url) ? 'invalid-url' : 'invalid-path');
    const folders = readInstallFolders(fields.folders);
    if (folders === null) return invalid(res, 'invalid-folders');
    const result = await installGuest(input, persistPath, { openchamberVersion, gitAccounts, folders, gitBinary: resolveGitBinaryForSpawn() });
    if (result.ok) await packageChanged(result.guest.id);
    sendInstalled(res, result);
  })(req, res));
  app.post('/api/guests/upload', route(failedInstall, async (req, res) => {
    const folders = readUploadFolders(req.query.folders);
    if (folders === null) return invalid(res, 'invalid-folders');
    const body = await readGuestUploadBody(req, guestUploadMaxBytes());
    if (!body.ok) return res.status(body.status).json({ error: body.error });
    const replace = req.query.replace === 'true';
    const result = await installGuestFromZipBuffer(body.buffer, persistPath, { openchamberVersion, replace, folders });
    if (result.ok) await packageChanged(result.guest.id);
    sendInstalled(res, result);
  }));
  registerGuestUpdateRoutes(app, { persistPath, openchamberVersion, resolveGitBinaryForSpawn, gitAccounts, loadGuest, packageChanged });
  app.delete('/api/guests/:id', route('uninstall guest', async (req, res) => {
    const { id } = req.params;
    if (!isGuestPanelId(id)) return missing(res);
    const guest = await loadGuest(id);
    const result = await uninstallGuest(id, persistPath, { pluginSecretVault });
    if (!result.ok) return res.status(result.code === 'bundled' ? 400 : 404).json({ error: result.code });
    await forgetGuestAuth(id, authPath);
    await deactivated({ guestId: id, guestName: guest?.name ?? id, removed: true });
    res.status(204).end();
  }));

  app.get('/api/guests/:id/oauth/status', guestRoute('read guest oauth status', async (guest, req, res) => {
    const origin = requestOrigin(req);
    const stored = await takeUsableGuestAuth(guest, authPath);
    const oauth = sdk.resolveIntegrationAuth(guest.integration ?? {}) === 'oauth';
    res.json({ ...await authOf(guest, stored), redirectUri: oauth && origin ? guestRedirectUri(origin, guest.id) : '' });
  }));
  app.put('/api/guests/:id/oauth/client', small, guestRoute('save guest oauth client', async (guest, req, res) => {
    const { integration, settings } = guest;
    if (!integration) return missing(res);
    if (sdk.resolveIntegrationAuth(integration) !== 'oauth') return invalid(res, 'NO_INTEGRATION');
    const input = client.safeParse(req.body).data;
    if (!input) return invalid(res, 'invalid-client');
    const { clientId, clientSecret } = input;
    res.json(toPublicGuestAuth(await saveGuestOAuthClient({ guest, persistPath: authPath, clientId, clientSecret }), integration, settings));
  }));
  app.put('/api/guests/:id/token', small, guestRoute('save guest token', async (guest, req, res) => {
    if (!guest.integration) return missing(res);
    if (sdk.resolveIntegrationAuth(guest.integration) !== 'token') return invalid(res, 'NO_TOKEN_AUTH');
    const input = access.safeParse(req.body).data;
    if (!input) return invalid(res, 'invalid-token');
    try {
      const { token, username } = input;
      await saveGuestAccessToken({ guest, persistPath: authPath, token, username });
      res.json(await authOf(guest, await getGuestAuth(guest.id, authPath)));
    } catch (error) {
      if (!(error instanceof GuestOAuthError)) throw error;
      refuse(res, error);
    }
  }));
  registerExtensionSettingsRoute(app, { authPath, loadGuest, trackers });
  app.put('/api/guests/:id/settings', small, guestRoute('save guest settings', async (guest, req, res) => {
    if (!guest.integration) return missing(res);
    if (!isPlainObject(req.body)) return invalid(res, 'invalid-settings');
    const fields = new Map(guest.integration.settings?.map(field => [field.id, field]));
    const secret = (key: string) => Boolean(fields.get(key)?.secret);
    const changes: Record<string, string> = {};
    for (const [key, raw] of Object.entries(req.body)) {
      if (!fields.has(key) || !isString(raw)) continue;
      const value = raw.trim().slice(0, 2000);
      if (value || !secret(key)) changes[key] = value;
    }
    let before = '';
    const stored = await patchGuestAuth(guest.id, current => {
      before = JSON.stringify(toolLinkSettingsOf(current, guest));
      const kept = Object.entries(current?.settings ?? {}).filter(([key]) => secret(key));
      return { settings: { ...Object.fromEntries(kept), ...changes } };
    }, authPath);
    if (before !== JSON.stringify(toolLinkSettingsOf(stored, guest))) announce();
    res.json(await authOf(guest, stored));
  }));
  app.post('/api/guests/:id/oauth/start', small, guestRoute('start guest oauth', async (guest, req, res) => {
    if (!guest.integration) return missing(res);
    try {
      if (sdk.resolveIntegrationAuth(guest.integration) === 'host') {
        const started = await startHostGuestAuthorization(guest.integration, trackers);
        return started ? res.json(started) : invalid(res, 'NO_INTEGRATION');
      }
      const origin = requestOrigin(req);
      if (!origin) return invalid(res, 'missing-origin');
      res.json(await startGuestAuthorization({ guest, persistPath: authPath, origin }));
    } catch (error) {
      if (!(error instanceof GuestOAuthError)) throw error;
      refuse(res, error);
    }
  }));
  app.get('/api/guests/:id/oauth/callback', async (req, res) => {
    const finish = (status: number, title: string, message: string) => {
      res.status(status).type('html').send(renderOauthCallbackPage({ title, message }));
    };
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest?.integration) return finish(404, 'Unknown extension', 'That extension is not installed.');
      await consumeGuestAuthorization({
        guest, persistPath: authPath, code: parameter(req, 'code'), state: parameter(req, 'state'),
        error: parameter(req, 'error'), errorDescription: parameter(req, 'error_description'),
      });
      finish(200, 'Connected', 'You can close this tab and return to OpenChamber.');
    } catch (error) {
      if (error instanceof GuestOAuthError) return finish(400, 'Could not connect', error.message);
      console.error('Failed to finish guest oauth:', error);
      finish(500, 'Could not connect', 'The authorization callback failed.');
    }
  });
  app.delete('/api/guests/:id/oauth', guestRoute('disconnect guest oauth', async (guest, _, res) => {
    await disconnectHostGuest(guest.integration, trackers);
    await dropGuestTokens(guest.id, authPath);
    res.json(await authOf(guest, await getGuestAuth(guest.id, authPath)));
  }));

  app.post('/api/guests/:id/request', medium, guestRoute('proxy guest request', async (guest, req, res) => {
    if (!guest.integration) return missing(res);
    try {
      if (await isDisabled(guest)) throw new GuestOAuthError(disabled(guest), 'DISABLED');
      if (!guest.capabilityGrants.includes('network')) {
        throw new GuestOAuthError(`${guest.name} has not been allowed to use external services. Review it in Settings → Extensions.`, 'NOT_GRANTED');
      }
      const input = outgoing.safeParse(req.body).data;
      if (!input) return invalid(res);
      const { method, path, query, body } = input;
      res.json(await proxyGuestRequest({ guest, trackers, persistPath: authPath, method, path, query, body }));
    } catch (error) {
      if (!(error instanceof GuestOAuthError)) throw error;
      refuse(res, error, error.code === 'DISCONNECTED' ? 409 : error.code === 'RESPONSE_TOO_LARGE' ? 502 : 400);
    }
  }));
  app.post('/api/guests/:id/service/request', medium, guestRoute('proxy guest service request', async (guest, req, res) => {
    const { service } = guest;
    if (!service) return missing(res);
    const input = serviceCall.safeParse(req.body).data;
    if (!input) return invalid(res);
    const { viewerId, method, path, query, body } = input;
    const viewer = viewerId ? surfaceViewerHeaders(guest.id, viewerId) ?? undefined : undefined;
    try {
      res.json(await proxyGuestServiceRequest({
        guestId: guest.id, guestName: guest.name, packageRoot: guest.packageRoot, service, granted: guest.capabilityGrants, persistPath,
        idleStopMs: service.keepRunning ? undefined : panelIdleStopMs, method, path, query, body, headers: withRequesterLocale(req, viewer),
      }));
    } catch (error) {
      if (!(error instanceof GuestServiceError)) throw error;
      sendServiceRequestFailure(res, error);
    }
  }));
  registerGuestServiceTransferRoute(app, { persistPath, panelIdleStopMs, loadGuest, surfaceViewerHeaders });
  app.post('/api/guests/:id/storage', medium, async (req, res) => {
    const { id } = req.params;
    const rejected = (message: string) => res.status(400).json({ error: 'HOST_REJECTED', message });
    const input = guestStorageRequestSchema.safeParse(req.body);
    if (!input.success || !isGuestPanelId(id)) return rejected('Invalid storage request.');
    if (input.data.scope === 'device') return rejected('Device storage is not available on this route.');
    try {
      return res.json(await runGuestStorage(persistPath, id, input.data, async () => {
        const guest = await loadGuest(id);
        if (!guest || guest.enabled === false || !hasGuestFrame(guest)) throw new Error('Extension is unavailable.');
        if (!sdk.requestedGuestCapabilities(guest).every(item => guest.capabilityGrants.includes(item))) throw new Error('Extension needs approval.');
      }));
    } catch { return rejected('Storage operation failed. Check extension approval and storage limits.'); }
  });
  app.post('/api/guests/:id/files', express.json({ limit: '12mb' }), guestRoute('run guest file operation', async (guest, req, res) => {
    if (await isDisabled(guest)) return res.status(400).json({ error: 'DISABLED', message: disabled(guest) });
    const input = fileCall.safeParse(req.body).data;
    if (!input) return invalid(res);
    const { directory } = await resolveOptionalProjectDirectory(req);
    const { op, path, content } = input;
    const result = await runGuestFileOperation({
      op, path, content, projectDirectory: directory, patterns: guest.filesystem ?? [], grants: guest.capabilityGrants, homeDir: os.homedir(),
    });
    if (result.ok) return res.json({ ok: true, result: result.result });
    res.status(result.code === 'NOT_FOUND' ? 404 : 400).json({ error: result.code, message: result.message });
  }, true));
  app.post('/api/guests/:id/generate', express.json({ limit: '512kb' }), guestRoute('run guest generation', async (guest, req, res) => {
    if (await isDisabled(guest)) return res.status(400).json({ error: 'DISABLED', message: disabled(guest) });
    if (!guest.capabilityGrants.includes('model')) return res.status(400).json({
      error: 'NOT_GRANTED', message: `${guest.name} has not been allowed to use the Small Model. Review it in Settings → Extensions.`,
    });
    const input = generation.safeParse(req.body).data;
    if (!input) return invalid(res);
    const { directory } = await resolveOptionalProjectDirectory(req);
    const preferredProviderID = text(200).safeParse(req.get('x-openchamber-provider')).data;
    const preferredModelID = preferredProviderID && text(200).safeParse(req.get('x-openchamber-model')).data;
    const { generateSmallModelText } = await getSmallModelService();
    try {
      const { prompt, system, maxOutputTokens } = input;
      const generated = await generateSmallModelText({
        prompt, system, maxOutputTokens, directory: directory || undefined, preferredProviderID, preferredModelID,
      });
      res.json({ ok: true, result: { text: String(generated?.text ?? '').slice(0, sdk.GUEST_GENERATE_TEXT_MAX) } });
    } catch (error) {
      const status = statusCode.safeParse(error).data?.statusCode;
      if (status === 404 || status === 422) return res.status(400).json({
        error: 'NO_MODEL', message: 'No Small Model is available. Choose one in Settings → Sessions → Small Model.',
      });
      console.error('Guest small-model generation failed:', messageOf(error));
      res.status(502).json({ error: 'MODEL_FAILED', message: 'The Small Model could not complete this request.' });
    }
  }, true));
  app.get('/api/guests/:id/service/status', guestRoute('read guest service status', async ({ id, service }, _, res) =>
    service ? res.json({ status: getServiceStatus(id) }) : missing(res)));
  app.get('/api/guests/:id/service/failure', guestRoute('read guest service failure', async ({ id, service }, _, res) =>
    service ? res.json({ failure: getServiceFailure(id) }) : missing(res)));

  app.put('/api/guests/:id/capabilities', small, guestRoute('record guest capabilities', async (guest, req, res) => {
    if (guest.source === 'bundled') return invalid(res, 'bundled');
    const input = capabilityGrantSchema.safeParse(req.body).data;
    if (!input) return invalid(res);
    const { granted, urlSchemes } = input;
    const { id, name } = guest;
    const saved = await recordGuestCapabilityGrants(persistPath, id, granted, { urlSchemes });
    if (!saved.ok) return res.status(saved.status).json(saved.body);
    if (granted.length) await activated(id);
    else {
      await stopGuestService(id);
      await deactivated({ guestId: id, guestName: name });
    }
    const { scope, previousScope } = saved;
    if (previousScope?.apiOrigin && scope.apiOrigin && !sameCredentialTarget(previousScope, scope)) await dropGuestTokens(id, authPath);
    return answer(res, id);
  }));
  registerGuestAvailabilityRoutes(app, { persistPath, loadGuest, activated, deactivated, announce, guestNotifier });
  app.put('/api/guests/:id/service/sockets', small, guestRoute('update guest service socket path', async ({ id, service }, req, res) => {
    if (!service) return missing(res);
    const input = socket.safeParse(req.body).data;
    if (!input) return invalid(res);
    if (!service.permissions?.sockets?.some(item => item.id === input.id)) {
      return res.status(400).json({ error: 'unknown-socket', message: 'Socket id is not declared by this service.' });
    }
    await setServiceSocketOverride(id, input.id, persistPath, input.path ?? null);
    announce();
    return answer(res, id);
  }));

  function packageSource(req: Request, path: string) {
    const host = address.safeParse(req.headers.host).data;
    return host ? `${req.protocol === 'https' ? 'https' : 'http'}://${host}${path}` : null;
  }
  async function serve(req: Request, res: Response, guest: InstalledGuest, source: string | null, token = '', theme?: QueryValue) {
    let path: string;
    try { path = decodeURIComponent(wildcard.parse(req.params.filePath)); }
    catch { return res.status(404).end(); }
    const served = await resolveGuestServedFile(guest.packageRoot, path, { hasRuntime: hasGuestFrame(guest) });
    const data = served && await fs.readFile(served.filePath).catch(() => null);
    if (!data) return res.status(404).end();
    const { contentType } = served;
    let body: string | Buffer = data;
    if (contentType === 'image/svg+xml') body = themedLogoSvg(data, theme) ?? data;
    if (contentType.startsWith('text/html')) body = injectGuestDocumentStyles(injectGuestAssetTokens(data.toString('utf8'), token));
    const origins = guest.capabilityGrants.includes('origins') ? guest.origins ?? [] : [];
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', `sandbox allow-scripts; ${sdk.guestFramePolicy(source, origins)}`);
    if (!res.getHeader('Access-Control-Allow-Origin')) res.setHeader('Access-Control-Allow-Origin', 'null');
    return res.send(body);
  }
  app.post('/api/guests/:id/frame-grant', guestRoute('grant extension frame', async (guest, req, res) => {
    if (!hasGuestFrame(guest)) return missing(res);
    res.setHeader('Cache-Control', 'no-store');
    res.json(grants.mintFrame(guest.id, req.query.inline === '1'));
  }));
  app.get('/api/guest-files/:grant/{*filePath}', async (req, res) => {
    try {
      const { grant = '' } = req.params;
      const id = grants.use(grant);
      if (!id) return void res.status(403).end();
      const guest = await loadGuest(id);
      if (!guest) return void res.status(404).end();
      await serve(req, res, guest, packageSource(req, `/api/guest-files/${grant}/`));
    } catch (error) {
      console.error('Failed to serve guest asset:', error);
      res.status(500).end();
    }
  });
  app.get('/api/guests/:id/{*filePath}', route('serve guest asset', async (req, res) => {
    const guest = await loadGuest(req.params.id);
    if (!guest) return res.status(404).end();
    return serve(req, res, guest, packageSource(req, `/api/guests/${guest.id}/`), parseGuestUrlToken(req.query.oc_url_token), req.query.theme);
  }));
  return { stopPackageWatch: () => watch?.stop() };
};
