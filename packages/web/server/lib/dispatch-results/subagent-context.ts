import type { OpenCode } from '@opencode/client';
import { asNonEmptyString } from '../shared/guards.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import { MODEL_REQUEST_HOOKS } from '../opencode/model-request-hooks.js';
import { reportContext } from './context.js';

type Client = Pick<ReturnType<typeof OpenCode.make>, 'message' | 'model'>;

const RECORD_LIMIT = 50;
const READ_TIMEOUT_MS = 1_000;
const KEPT_DAYS = 30;

export const createSubagentContextCallback = ({ client, resolveDirectory }: {
  client: (directory: string) => Client;
  resolveDirectory: (sessionID: string) => Promise<string | null | undefined>;
}) => {
  const read = async (sessionID: string) => {
    const opencode = client(await resolveDirectory(sessionID) ?? '');
    const page = await opencode.message.list({ sessionID, limit: RECORD_LIMIT, order: 'desc' }, { signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
    const now = 'now';
    return reportContext(opencode, sessionID, [{ type: 'idle', id: now }, ...page.data], now, RECORD_LIMIT);
  };
  return {
    registerRoutes: (app: Application, express: Pick<ExpressFactory, 'json'>, authorize: (req: Pick<Request, 'socket' | 'headers'>) => boolean) => {
      app.post<{ sessionID?: unknown }>('/api/openchamber/agent-tool/subagent-context', express.json({ limit: '16kb' }), async (req, res) => {
        if (!authorize(req)) return res.status(401).json({ error: 'Unauthorized' });
        const sessionID = asNonEmptyString(req.body?.sessionID);
        const line = sessionID ? await read(sessionID).catch(() => undefined) : undefined;
        return res.json({ line: line ?? null });
      });
    },
  };
};

export const SUBAGENT_CONTEXT_HOOK = `
    const reportLines = "subagent-context:"
    const reportKeys = async (message, text) => {
      const { createHash } = await import("node:crypto")
      return [message.id, createHash("sha256").update(text).digest("hex")].map((key) => reportLines + key)
    }
    const readReportLine = async (connection, childID) => {
      try {
        const response = await fetch(connection.url + "/subagent-context", {
          method: "POST",
          headers: { authorization: "Bearer " + connection.token, "content-type": "application/json" },
          body: JSON.stringify({ sessionID: childID }),
          signal: AbortSignal.timeout(2000),
        })
        const line = response.ok ? (await response.json())?.line : null
        return typeof line === "string" ? line : null
      } catch {
        return null
      }
    }
    const addReportContext = async (draft) => {
      const connection = ctx.storage && resolveConnection()
      if (!connection || !Array.isArray(draft.messages)) return
      const answered = draft.messages.findLastIndex((message) => message.role === "assistant")
      await Promise.all(draft.messages.map(async (message, index) => {
        if (message.role !== "user" || message.metadata?.source !== "subagent" || typeof message.metadata.childID !== "string") return
        const at = Array.isArray(message.content) ? message.content.findIndex((part) => part.type === "text") : -1
        const text = message.content[at]?.text
        const body = typeof text === "string" ? text.indexOf(">\\n") + 2 : 1
        if (body < 2 || text.startsWith("Context: ", body)) return
        const [own, copied] = await reportKeys(message, text)
        const saved = await ctx.storage.get(own) ?? await ctx.storage.get(copied)
        let line = index > answered ? (await ctx.storage.get(own))?.line : saved?.line
        if (!line && index > answered) {
          line = await readReportLine(connection, message.metadata.childID)
          if (line) for (const key of saved ? [own] : [own, copied]) await ctx.storage.set(key, { line, at: Date.now() })
        }
        if (!line) return
        const content = message.content.with(at, { ...message.content[at], text: text.slice(0, body) + line + "\\n" + text.slice(body) })
        draft.messages[index] = { ...message, content }
      })).catch((error) => console.warn("[openchamber] could not add the context reading to a subagent report:", error?.message ?? error))
    }
    for (const name of ${JSON.stringify(MODEL_REQUEST_HOOKS)}) await ctx.session.hook(name, addReportContext)
    const dropOldReportLines = async () => {
      let after
      do {
        const page = await ctx.storage.scan({ prefix: reportLines, after, limit: 200 })
        for (const { key, value } of page.entries) if (!(value?.at > Date.now() - ${KEPT_DAYS * 86_400_000})) await ctx.storage.remove(key)
        after = page.next
      } while (after)
    }
    if (ctx.storage) void dropOldReportLines().catch(() => {})`;
