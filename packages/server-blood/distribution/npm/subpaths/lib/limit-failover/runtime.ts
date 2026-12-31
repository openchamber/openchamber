import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { classifyLimitFailure, LIMIT_ERROR_TYPES, reportSchema, type LimitReport } from './policy.js';
import type { LimitFailoverDecision, LimitFailoverAnnouncement, StoredFailoverSettings, createLimitFailoverRuntime as Create } from '../../../contracts/lib/limit-failover/runtime.js';

const settleSchema = z.object({ ticket: z.string().min(1), applied: z.boolean(), borrowed: z.boolean().default(false) });

const PLUGIN_ID = 'openchamber-limit-failover';
const ROUTE = '/api/openchamber/limit-failover';

const ACCOUNT_LEASE_MS = 20_000;

const PLUGIN_PACKAGE_JSON = `${JSON.stringify({
  name: PLUGIN_ID,
  version: '0.0.0',
  private: true,
  type: 'module',
  exports: { '.': './index.js' },
}, null, 2)}\n`;

export const LIMIT_FAILOVER_PLUGIN_HELPERS = `const LIMIT_ERROR_TYPES = new Set(${JSON.stringify([...LIMIT_ERROR_TYPES])})
const LIMIT_FAILOVER_ROUTE = ${JSON.stringify(ROUTE)}
const ACCOUNT_LEASE_MS = ${ACCOUNT_LEASE_MS}
// Accounts of the OpenCode Console: its providers reach one gateway over HTTP with the account's secret in a header.
const CONSOLE_INTEGRATION_ID = "opencode"
const GO_PROVIDER_ID = "opencode-go"
const CONSOLE_DEFAULT_SERVER = "https://opencode.ai/console"
const CONSOLE_RETIRED_SERVER = "https://console.opencode.ai"
const CONSOLE_WORKSPACE_HEADER = "x-opencode-org-id"

// Location-scoped reads answer { location, data }.
const failoverAccounts = async (ctx, providerID) => {
  const provider = (await ctx.provider.get({ providerID }).catch(() => undefined))?.data
  const integrationID = provider?.integrationID ?? providerID
  const integration = (await ctx.integration.get({ integrationID }).catch(() => undefined))?.data
  const active = await ctx.integration.connection.active(integrationID).catch(() => undefined)
  // Go keys saved before a Console account took Go over stay under Go's own integration, and open the same gateway.
  const strandedGoKeys = integrationID === CONSOLE_INTEGRATION_ID && providerID === GO_PROVIDER_ID
    ? (await ctx.integration.get({ integrationID: GO_PROVIDER_ID }).catch(() => undefined))?.data?.connections ?? []
    : []
  const connections = [...(integration?.connections ?? []), ...strandedGoKeys].filter((connection) => connection.type === "credential")
  return {
    integrationID,
    active,
    connections,
    credentials: connections.map((connection) => ({ id: connection.id, label: connection.label })),
    activeCredentialID: active?.type === "credential" ? active.id : undefined,
  }
}

// A borrowed account lasts until the active account's limit resets, or until the user makes another one active.
const borrowedAccount = (borrowedAccounts, providerID, activeCredentialID) => {
  const borrowed = borrowedAccounts.get(providerID)
  if (borrowed && borrowed.primaryID === activeCredentialID && borrowed.until > Date.now()) return borrowed
  borrowedAccounts.delete(providerID)
  return undefined
}

// The Console a credential belongs to, as OpenCode's console-access.ts reads it.
const consoleServer = (value) => {
  const server = typeof value.metadata?.server === "string" ? value.metadata.server : CONSOLE_DEFAULT_SERVER
  return server === CONSOLE_RETIRED_SERVER || server.startsWith(CONSOLE_RETIRED_SERVER + "/")
    ? CONSOLE_DEFAULT_SERVER + server.slice(CONSOLE_RETIRED_SERVER.length)
    : server
}

// What a request needs to go out as the borrowed account: each account's secret, and proof that both belong to
// one Console, so a secret never reaches a server its account did not sign in to.
const borrowedSecrets = async (ctx, accounts, credentialID) => {
  const resolve = (connection) => connection && ctx.integration.connection.resolve(connection).catch(() => undefined)
  const [from, to] = await Promise.all([
    resolve(accounts.active),
    resolve(accounts.connections.find((connection) => connection.id === credentialID)),
  ])
  const secret = (value) => (value?.type === "key" ? value.key : value?.type === "oauth" ? value.access : undefined)
  if (!secret(from) || !secret(to) || consoleServer(from) !== consoleServer(to)) return undefined
  const workspace = (value) => (typeof value.metadata?.orgID === "string" && value.metadata.orgID ? value.metadata.orgID : undefined)
  return { from: secret(from), to: secret(to), fromWorkspace: workspace(from), toWorkspace: workspace(to) }
}

// OpenCode builds every request with the active account. This puts the borrowed account's secret where the
// active one's stands in the headers, so the active account never changes.
const borrowCredentials = async (ctx, borrowedAccounts, event) => {
  const providerID = event.model.providerID
  if (!borrowedAccounts.has(providerID)) return
  const accounts = await failoverAccounts(ctx, providerID)
  const borrowed = borrowedAccount(borrowedAccounts, providerID, accounts.activeCredentialID)
  const secrets = borrowed && await borrowedSecrets(ctx, accounts, borrowed.credentialID)
  if (!secrets) return
  for (const [name, value] of [...event.request.headers]) {
    if (value.includes(secrets.from)) event.request.headers.set(name, value.replaceAll(secrets.from, secrets.to))
    // The Console's config pins the active account's workspace in a header, and refuses a credential of another
    // workspace sent with it.
    else if (value === secrets.fromWorkspace) event.request.headers.delete(name)
  }
  // The request names the borrowed account's workspace the way the Console's config would for it: an account
  // signed in to a workspace sends it, and one without (a key belongs to one already) sends none.
  if (secrets.toWorkspace) event.request.headers.set(CONSOLE_WORKSPACE_HEADER, secrets.toWorkspace)
}
`;

export const createLimitFailoverSetupCode = ({ callbackExpr }: { callbackExpr: string }) => `    // Provider id -> { primaryID, credentialID, until }: the account requests borrow while the active one waits
    // out its limit. Kept with the hooks of this plugin instance, so a reloaded plugin starts without either.
    const borrowedAccounts = new Map()
    const borrowingProviders = new Set()
    // Session id -> the last attempt of a summary whose account no longer is the active one. OpenCode builds a
    // summary once and sends it again as it is, so its later refusals say nothing about the account active by then.
    const outdatedSummaries = new Map()
    const keepOutdatedSummary = (event) => {
      if (event.decision?.retry) outdatedSummaries.set(event.sessionID, event.attempt)
    }
    await ctx.session.hook("retry", async (event) => {
      if (event.agent === "openchamber-private-review") return
      if (!LIMIT_ERROR_TYPES.has(event.error?.type)) return
      const summary = event.kind === "compaction"
      if (summary) {
        const lastAttempt = outdatedSummaries.get(event.sessionID)
        outdatedSummaries.delete(event.sessionID)
        // Attempts count up within one summary. A new one starts over.
        if (lastAttempt !== undefined && event.attempt > lastAttempt) {
          keepOutdatedSummary(event)
          return
        }
      }
      const target = (${callbackExpr})
      if (!target) return
      try {
        const sentAt = Date.now()
        const providerID = event.model.providerID
        const accounts = await failoverAccounts(ctx, providerID)
        const borrowed = borrowedAccount(borrowedAccounts, providerID, accounts.activeCredentialID)
        const response = await fetch(target.url, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer " + target.token },
          body: JSON.stringify({
            sessionID: event.sessionID,
            providerID,
            modelID: event.model.id,
            error: {
              type: event.error.type,
              message: event.error.message,
              body: event.error.response?.body,
              retryAfterMs: event.error.retryAfterMs,
            },
            proposed: event.decision,
            credentials: accounts.credentials,
            // The account the failed request went out with.
            activeCredentialID: borrowed?.credentialID ?? accounts.activeCredentialID,
          }),
          signal: AbortSignal.timeout(10_000),
        })
        if (!response.ok) return
        const answer = await response.json()
        if (answer.action === "retry") {
          // Without a borrow, a Console summary goes out with the active account, so its next refusal still counts.
          if (summary && accounts.integrationID !== CONSOLE_INTEGRATION_ID) keepOutdatedSummary(event)
          else event.decision = { retry: true, delay: 0 }
          return
        }
        if (answer.action !== "use-credential" && answer.action !== "switch-model") {
          // The borrowed account ran out too and nothing is left to move to. Requests go back to the account the user
          // made active, and this one goes out on it once more, so the turn ends with that account's own error.
          // A short throttle is not running out: the borrow stays, and OpenCode retries it on the same account.
          if (borrowed && answer.exhausted) {
            borrowedAccounts.delete(providerID)
            if (!event.decision?.retry) event.decision = { retry: true, delay: 0 }
          }
          return
        }
        // The server announces a move only once it happened, and holds account
        // writes until it hears the outcome, so it hears it either way.
        const settle = (applied, borrowed = false) => fetch(target.url + "/settle", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer " + target.token },
          body: JSON.stringify({ ticket: answer.ticket, applied, borrowed }),
          signal: AbortSignal.timeout(10_000),
        }).catch(() => undefined)
        // A Console account is borrowed; any other is made active, under the server's hold on account writes.
        const borrows = answer.action === "use-credential" && accounts.integrationID === CONSOLE_INTEGRATION_ID
        try {
          // An account another writer made active after the report is fresh: retry on it instead.
          const current = await failoverAccounts(ctx, providerID)
          if (current.activeCredentialID !== accounts.activeCredentialID) {
            await settle(false)
            if (summary) keepOutdatedSummary(event)
            else event.decision = { retry: true, delay: 0 }
            return
          }
          if (borrows) {
            if (!await borrowedSecrets(ctx, accounts, answer.credentialID)) throw new Error("account cannot be borrowed")
            if (!borrowingProviders.has(providerID)) {
              await ctx.session.hook("http.request", (request) => borrowCredentials(ctx, borrowedAccounts, request), { providerID })
              borrowingProviders.add(providerID)
            }
            borrowedAccounts.set(providerID, {
              primaryID: accounts.activeCredentialID,
              credentialID: answer.credentialID,
              until: borrowed?.until ?? answer.resetAt,
            })
          } else if (answer.action === "use-credential") {
            // Half the lease is left for the write itself, which the lease must outlast.
            if (Date.now() - sentAt >= ACCOUNT_LEASE_MS / 2) throw new Error("account lease running out")
            await ctx.credential.activate({ credentialID: answer.credentialID })
          } else {
            const session = await ctx.session.get({ sessionID: event.sessionID })
            const info = session?.data ?? session
            const owner = info?.metadata?.openchamber
            if (owner?.poolId || owner?.roundId) {
              await settle(false)
              return
            }
            const own = info?.model
            const sameModel = (a, b) => a.providerID === b.providerID && a.id === b.id
            // An OpenCode that does not name the request kind gets the move below for every request.
            if (event.kind && own && sameModel(own, answer.model)) {
              // Moved while this request was out. A turn sent again runs on the fallback; a summary would not.
              await settle(false)
              if (!summary) event.decision = { retry: true, delay: 0 }
              return
            }
            if (summary && event.sessionModel && !sameModel(event.sessionModel, event.model)) {
              // The summary's own model ran out, not the one the session runs on.
              await settle(false)
              return
            }
            await ctx.session.switchModel({ sessionID: event.sessionID, model: answer.model })
          }
        } catch {
          await settle(false)
          return
        }
        // Of all moves, only a borrowed account reaches a summary: the request hook puts it into every attempt.
        if (!summary || borrows) event.decision = { retry: true, delay: 0 }
        else if (answer.action === "use-credential") keepOutdatedSummary(event)
        await settle(true, borrows)
      } catch {
        // OpenCode's own decision stands when the server cannot be reached.
      }
    })`;

const PLUGIN_SOURCE = `${LIMIT_FAILOVER_PLUGIN_HELPERS}
const callback = () => {
  const base = process.env.OPENCHAMBER_AGENT_TOOL_URL
  const token = process.env.OPENCHAMBER_AGENT_TOOL_TOKEN
  if (!base || !token || !URL.canParse(base)) return null
  return { url: new URL(LIMIT_FAILOVER_ROUTE, base).href, token }
}

export default {
  id: ${JSON.stringify(PLUGIN_ID)},
  setup: async (ctx) => {
${createLimitFailoverSetupCode({ callbackExpr: 'callback()' })}
  },
}
`;

type Ticket = { sessionID: string; credentialID: string | null; announcement: LimitFailoverAnnouncement | null; openedAt: number };
type State = {
  exhausted: Map<string, number>;
  switched: Map<string, number>;
  settled: Map<string, number>;
  tickets: Map<string, Ticket & { release: () => void }>;
  open(ticket: Ticket): string;
};
type Failure = ReturnType<typeof classifyLimitFailure>;
const begin = binding<(state: State, report: LimitReport, at: number, failure: Failure) => LimitFailoverDecision | undefined>('failover.begin');
const choose = binding<(state: State, report: LimitReport, at: number, failure: Failure, settings: StoredFailoverSettings | null) => LimitFailoverDecision>('failover.choose');
const note = binding<(state: State, at: number, id: string) => void>('failover.note');
const close = binding<(state: State, id: string, applied: boolean, borrowed: boolean, emit: Parameters<typeof Create>[0]['broadcastUiEvent']) => boolean>('failover.settle');

export const createLimitFailoverRuntime: typeof Create = ({ fsPromises, path, instanceDir, readSettings, authorizeRequest, broadcastUiEvent, now = Date.now }) => {
  const location = (root: string) => path.join(root, 'limit-failover', PLUGIN_ID);
  const leases = new Map<string, Promise<void>>();
  const state: State = {
    exhausted: new Map(), switched: new Map(), settled: new Map(), tickets: new Map(),
    open(ticket) {
      const id = randomUUID();
      leases.set(id, new Promise<void>(resolve => {
        const release = () => { clearTimeout(timer); leases.delete(id); resolve(); };
        const timer = setTimeout(release, ACCOUNT_LEASE_MS);
        timer.unref?.();
        state.tickets.set(id, { ...ticket, release });
      }));
      return id;
    },
  };
  let tail: Promise<unknown> = Promise.resolve();
  function enqueue<T>(callback: () => Promise<T>, hold: (value: T) => Promise<void> | undefined = () => undefined) {
    const result = tail.then(callback);
    tail = result.then(hold).catch(() => undefined);
    return result;
  }
  const decide = (report: LimitReport) => enqueue(async () => {
    const at = now();
    const failure = classifyLimitFailure(report, at);
    return begin(state, report, at, failure) ?? choose(state, report, at, failure, await Promise.resolve(readSettings()).catch(() => null));
  }, decision => 'ticket' in decision ? leases.get(decision.ticket) : undefined);
  const settle = (id: string, applied: boolean, borrowed = false) => close(state, id, applied, borrowed, broadcastUiEvent);
  return {
    pluginDirectory: location(instanceDir),
    async materializePlugin(target = instanceDir) {
      const dir = location(target);
      await fsPromises.mkdir(dir, { recursive: true });
      await fsPromises.writeFile(path.join(dir, 'package.json'), PLUGIN_PACKAGE_JSON, { mode: 0o600 });
      await fsPromises.writeFile(path.join(dir, 'index.js'), PLUGIN_SOURCE, { mode: 0o600 });
      return dir;
    },
    decide, settle,
    withAccountWrite: run => enqueue(run),
    noteAccountSwitch: id => note(state, now(), id),
    registerRoutes(app, express) {
      app.post(ROUTE, express.json({ limit: '256kb' }), async (req, res) => {
        if (!authorizeRequest(req)) return res.status(401).json({ error: 'Unauthorized' });
        const parsed = reportSchema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: 'Invalid limit report' });
        const answer = await decide(parsed.data);
        if (!res.destroyed) return res.json(answer);
        if ('ticket' in answer) settle(answer.ticket, false);
      });
      app.post(`${ROUTE}/settle`, express.json({ limit: '16kb' }), (req, res) => {
        if (!authorizeRequest(req)) return res.status(401).json({ error: 'Unauthorized' });
        const parsed = settleSchema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: 'Invalid outcome' });
        const { ticket, applied, borrowed } = parsed.data;
        return res.json({ settled: settle(ticket, applied, borrowed) });
      });
    },
  };
};
