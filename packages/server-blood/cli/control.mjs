import { spawnSync } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { schedule } from './schedule.mjs';

const json = (body, status = 200) => Response.json(body, { status });
const refuse = (status, error) => { throw json({ error }, status); };
const idOk = id => typeof id === 'string' && /^ses_[a-zA-Z0-9_-]+$/.test(id);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const dispatch = new Set(['session.create', 'session.send', 'session.fork']);
const writes = new Set(['schedule.create', 'schedule.update', 'schedule.delete', 'schedule.toggle', 'schedule.run']);
const reads = new Set(['projects.list', 'models.list', 'session.list']);

export function createControl({ client, project, directory, authorize, pending, scheduler, cancelled, ownerFork }, upstream, token) {
  let writing = false;
  return async request => {
    let locked = false;
    try {
      const envelope = await request.json().catch(() => null);
      if (!object(envelope) || typeof envelope.action !== 'string' || !object(envelope.input) ||
          Object.keys(envelope).some(key => key !== 'action' && key !== 'input')) refuse(400, 'Invalid control request');
      const { action, input } = envelope;
      if (['wait', 'lastAssistant'].some(k => k in input && typeof input[k] !== 'boolean') ||
          ['title', 'prompt', 'sessionId', 'directory', 'projectId'].some(k => k in input && typeof input[k] !== 'string')) {
        refuse(400, 'Invalid control input');
      }
      const target = input.sessionId;
      const signal = request.signal;
      const scope = Object.freeze({ action, directory, project, sessionId: target, taskId: input.taskId });
      function check(id = target) {
        if (signal.aborted || cancelled?.({ ...scope, sessionId: id })) refuse(499, 'OpenChamber action was cancelled');
        if (authorize({ ...scope, sessionId: id, input: structuredClone(input) }) !== true) refuse(403, 'Not authorized');
      }
      function native(op, fields = {}) {
        const child = spawnSync(client, [], {
          encoding: 'utf8', timeout: 5000, maxBuffer: 16777216,
          input: JSON.stringify({ op, directory, project, allowed: true, request: envelope, now: Date.now(), ...fields }),
        });
        if (child.status !== 0) refuse(503, 'CLI service unavailable');
        const [status, body] = JSON.parse(child.stdout);
        if (status >= 400) throw json(body, status);
        return { status, body };
      }
      async function owner(path, body, id = target) {
        check(id);
        const response = await fetch(upstream + path, {
          signal, redirect: 'error', method: body ? 'POST' : 'GET',
          headers: { authorization: `Bearer ${token}`, 'x-opencode-directory': encodeURIComponent(directory),
            ...(body && { 'content-type': 'application/json' }) },
          body: body && JSON.stringify(body),
        });
        const result = await response.json().catch(() => null);
        check(id);
        if (!response.ok) {
          if (typeof result?.error === 'string') refuse(response.status, result.error);
          refuse(response.status, 'Owner request failed');
        }
        if (!object(result) || result.partial || result.complete === false) refuse(502, 'Incomplete owner response');
        return result;
      }
      const read = (action, input, id) => owner('/api/openchamber/control', { action, input }, id);
      async function status(id) {
        if (!idOk(id)) refuse(400, 'Invalid session ID');
        const result = await read('session.status', { sessionId: id, directory }, id);
        if (result.directory !== directory || result.sessionId !== id ||
            !['idle', 'busy', 'waiting'].includes(result.sessionStatus?.type)) refuse(502, 'Invalid session status');
        if (result.sessionStatus.type === 'busy') {
          const waitingOn = pending(id);
          if (!Array.isArray(waitingOn)) refuse(503, 'Pending requests unavailable');
          if (waitingOn.length) result.sessionStatus = { type: 'waiting', waitingOn };
        }
        return result;
      }
      async function owned(id, write) {
        const live = await status(id);
        const { data: row } = await owner(`/api/session/${id}`, undefined, id);
        const meta = row?.metadata;
        if (row?.id !== id || row.location?.directory !== directory ||
            (row.directory !== undefined && row.directory !== directory) || (meta != null && !object(meta)) ||
            (meta?.hidden ?? false) !== false || meta?.openchamber?.remoteOwner != null || (write && (row.parentID != null || !object(row.time) ||
              row.time.archived != null || meta?.openchamber?.kind != null || meta?.openchamber?.parentID != null ||
              (meta?.openchamber != null && !object(meta.openchamber)) || live.sessionStatus.type !== 'idle'))) {
          refuse(403, 'Dispatch denied');
        }
        return row;
      }
      async function messages(id, query, live) {
        const row = await owned(id, false);
        const snapshot = { active: live.type === 'idle' ? {} : { [id]: {} }, waiting: { [id]: live.waitingOn ?? [] } };
        const pages = [];
        const cursors = new Set();
        let size = 0;
        for (;;) {
          const result = native('messages', { id, row, snapshot, pages, input: query });
          if (result.status === 200) {
            await status(id);
            return result.body;
          }
          if (result.status !== 202 || pages.length >= 32) refuse(502, 'Incomplete messages page');
          const page = await owner(`/api/session/${id}/message?${new URLSearchParams(result.body)}`, undefined, id);
          size += Buffer.byteLength(JSON.stringify(page));
          const next = page.cursor?.next;
          if (size > 16777216 || !Array.isArray(page.data) || page.data.some(item => !object(item) ||
              (item.sessionID !== undefined && item.sessionID !== id)) || (page.cursor != null && !object(page.cursor)) ||
              (next != null && (typeof next !== 'string' || !next || !page.data.length || cursors.has(next)))) {
            refuse(502, 'Invalid session messages');
          }
          if (next != null) cursors.add(next);
          pages.push(page);
        }
      }
      const last = async (id, live) => (await messages(id, { lastAssistant: true }, live)).messages[0] ?? null;
      const started = Date.now();
      async function wait(id, prompt, baseline) {
        const begin = performance.now();
        let seen = false;
        for (;;) {
          const { sessionStatus: live } = await status(id);
          const latest = live.type === 'idle' && !seen && prompt ? await last(id, live) : null;
          const decision = native('observe', { live: live.type, prompt, baseline, seen, started, last: latest,
            elapsed: Math.floor(performance.now() - begin), seconds: input.timeout ?? 600 });
          if (decision.status === 200) return live;
          seen = decision.body.seen;
          await pause(decision.body.delay, undefined, { signal });
        }
      }
      check();
      const plan = native('admit').body;
      if (input.projectId !== undefined && (input.directory !== undefined || input.projectId !== project)) {
        refuse(403, 'Project not authorized');
      }
      if (dispatch.has(action) || writes.has(action)) {
        if (writing) refuse(409, 'Another operation is in progress');
        writing = locked = true;
      }
      if (action.startsWith('schedule.') || dispatch.has(action)) {
        const projects = await read('projects.list', {});
        if (!projects.projects?.some(p => p.path === directory && p.id === project)) refuse(403, 'Project not authorized');
      }
      if (action.startsWith('schedule.')) {
        if (!scheduler) refuse(503, 'Scheduler unavailable');
        return await schedule(scheduler, action, input, { directory, project, owned, check });
      }
      if (action === 'session.status') return json(await status(target));
      if (action === 'session.messages') {
        const live = input.wait ? await wait(target, false, '') : (await status(target)).sessionStatus;
        return json(await messages(target, input, live));
      }
      if (reads.has(action)) return json(await read(action, input));
      if (!dispatch.has(action)) refuse(403, 'Unsupported CLI action');
      const create = action === 'session.create';
      const fork = action === 'session.fork';
      const keys = new Set(['directory', 'prompt', 'wait', 'lastAssistant', 'timeout',
        ...(fork ? ['messageId'] : []),
        ...(create ? ['title', 'projectId'] : ['sessionId'])]);
      if ((fork && ownerFork !== true) || Object.keys(input).some(key => !keys.has(key)) ||
          plan.payload.prompt?.startsWith('/') || (input.directory !== directory && input.projectId !== project)) {
        refuse(403, 'Dispatch denied');
      }
      let id = target;
      if (create) {
        const created = await owner('/api/session', { title: plan.payload.title, location: { directory } });
        id = created.data?.id;
        if (!idOk(id)) refuse(502, 'Invalid created session');
      }
      const prompt = Boolean(plan.payload.prompt);
      const baseline = prompt && plan.wait && !create && !fork ? (await last(id, { type: 'idle' }))?.id ?? '' : '';
      await owned(id, true);
      let result;
      if (fork) {
        if (input.messageId !== undefined && (typeof input.messageId !== 'string' || !/^msg_[a-zA-Z0-9_-]+$/.test(input.messageId))) {
          refuse(400, 'Invalid fork message');
        }
        result = await owner(`/api/session/${id}/fork`, { prompt: plan.payload.prompt, messageId: input.messageId }, id);
        if (!idOk(result.sessionId) || result.sessionId === id || result.sourceSessionId !== id ||
            result.directory !== directory || result.action !== 'fork' || result.promptDispatched !== true ||
            result.dispatchedAsCommand !== false || Object.keys(result).length !== 6) refuse(502, 'Invalid fork receipt');
        id = result.sessionId;
        check(id);
      } else if (prompt) {
        const posted = await owner(`/api/session/${id}/prompt`, { text: plan.payload.prompt }, id);
        if (!/^msg_[a-zA-Z0-9_-]+$/.test(posted.data?.id ?? '')) refuse(502, 'Invalid prompt receipt');
      }
      const receipt = native('receipt', { receipt: result ?? { sessionId: id, directory, action: create ? undefined : 'send',
        promptDispatched: prompt, dispatchedAsCommand: false } }).body;
      writing = locked = false;
      if (plan.wait) {
        receipt.sessionStatus = await wait(id, prompt, baseline);
        if (input.lastAssistant) receipt.lastAssistantMessage = await last(id, receipt.sessionStatus);
      }
      check(id);
      return json(receipt);
    } catch (error) {
      if (error instanceof Response) return error;
      if (request.signal.aborted) return json({ error: 'OpenChamber action was cancelled' }, 499);
      return json({ error: 'CLI service unavailable' }, 503);
    } finally {
      if (locked) writing = false;
    }
  };
}
