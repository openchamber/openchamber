import { MODEL_REQUEST_HOOKS } from '../opencode/model-request-hooks.js';

type PermissionRule = { action: string; resource: string; effect: 'deny' | 'allow' | 'ask' };
type ControlMetadata = { openchamber?: unknown };

export const leadRefusal = "A lead starts work through openchamber so it appears on your board and reports back: session.create {prompt} for a chat of the user's, session.create {outcome, authority} to hand work off, squad.create {outcome, authority} for a team. Sessions made directly in OpenCode are not tracked.";

export const leadTools = ['opencode_session_create', 'opencode_session_fork'];
const hidden = leadTools.map((action): PermissionRule => ({ action, resource: '*', effect: 'deny' }));

type Session = {
  parentID?: string | null | undefined;
  metadata?: { openchamber?: { lead?: { at: number } | null | undefined } | null | undefined } | null | undefined;
  permissions?: PermissionRule[];
};

export const metadataRefusal = 'Session metadata under "openchamber" is managed by OpenChamber and cannot be changed from a script.';

export function isLeadSession(session: Session) {
  return !session.parentID && Number.isFinite(session.metadata?.openchamber?.lead?.at);
}

export function preserveControl<Metadata, Current>(metadata: Metadata & ControlMetadata, current?: Current & ControlMetadata): Omit<Metadata, 'openchamber'> & ControlMetadata {
  const result = { ...metadata };
  if (current && Object.hasOwn(current, 'openchamber')) result.openchamber = current.openchamber;
  else delete result.openchamber;
  return result;
}

export function leadPermissions(session: Session) {
  const rules = session.permissions ?? [];
  return isLeadSession(session) ? [...rules, ...hidden] : rules;
}

function createsSession(action: string, resources: string[]) {
  return action === 'opencode_api' && resources.some(resource => resource === 'POST /api/session' || /^POST \/api\/session\/[^/]+\/fork$/.test(resource));
}

export function leadDenied(session: Session, action: string, resources: string[]) {
  return isLeadSession(session) && (leadTools.includes(action) || createsSession(action, resources));
}

export const LEAD_POLICY_HOOK = `
    const leadTools = ${JSON.stringify(leadTools)}
    const createsSession = ${createsSession.toString()}
    const isLeadSession = ${isLeadSession.toString()}
    const policySession = async sessionID => {
      const session = await ctx.session.get({ sessionID })
      if (!session || session.error) throw new Error("Session unavailable")
      return session.data ?? session
    }
    const leadSession = async sessionID => isLeadSession(await policySession(sessionID))
    const protectedWrite = async (resource, preview) => {
      const fork = /^POST \\/api\\/session\\/([^/]+)\\/fork$/.exec(resource)
      const patch = /^PATCH \\/api\\/session\\/([^/]+)$/.exec(resource)
      if (!fork && !patch && resource !== "POST /api/session") return false
      const control = async id => (await policySession(id)).metadata?.openchamber
      if (fork) return await control(decodeURIComponent(fork[1])) !== undefined
      const body = preview === undefined ? {} : JSON.parse(preview)
      if (!patch) return body.metadata?.openchamber !== undefined ||
        (body.metadata === undefined && !!body.parentID && await control(body.parentID) !== undefined)
      if (body.metadata === undefined) return false
      const { isDeepStrictEqual } = await import("node:util")
      return !isDeepStrictEqual(await control(decodeURIComponent(patch[1])), body.metadata?.openchamber)
    }
    if (ctx.permission?.hook) await ctx.permission.hook("evaluate", async event => {
      if ((leadTools.includes(event.action) || createsSession(event.action, event.resources)) &&
          await leadSession(event.sessionID).catch(() => true)) {
        event.effect = "deny"
        event.message = ${JSON.stringify(leadRefusal)}
        return
      }
      if (event.action !== "opencode_api" || event.metadata?.openchamberServerGuard) return
      for (const resource of event.resources) {
        if (!await protectedWrite(resource, event.metadata?.input?.body).catch(() => true)) continue
        event.effect = "deny"
        event.message = ${JSON.stringify(metadataRefusal)}
        return
      }
    })
    for (const name of ${JSON.stringify(MODEL_REQUEST_HOOKS)}) await ctx.session.hook(name, async draft => {
      if (!leadTools.some(id => draft.tools?.[id]) || !await leadSession(draft.sessionID)) return
      for (const id of leadTools) delete draft.tools[id]
    })`;
