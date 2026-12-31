import { z } from 'zod';
import { WAIT_SUMMARY_MAX } from '@openchamber/sdk';
import { binding } from '../../native.js';
import { isOpenCodeOlderThan } from '../opencode/compatibility.js';
import { scriptHistoryOf } from './script-history.js';
import { parseJson } from './wait-file.js';
import type * as API from '../../../contracts/lib/extension-waits/script-wait.js';
export type { ScriptArgs, ScriptArgsInput, ScriptAutomationRequest, ScriptCheck } from '../../../contracts/lib/extension-waits/script-wait.js';

export const SCRIPT_SOURCE = 'script';
export const SCRIPT_CODE_MAX = 8000;
export const SCRIPT: typeof API.SCRIPT = {
  source: SCRIPT_SOURCE, extension: 'OpenChamber', title: 'Script',
  description: binding<() => string>('waits.scriptDescription')(),
  params: {
    code: { type: 'string', description: 'The script, at most 8000 characters', required: true },
    minutes: { type: 'number', description: 'Whole minutes between runs, 1 to 1440', required: true },
    hours: { type: 'number', description: 'How long to keep checking, 1 to 168 whole hours; 24 when left out' },
  },
};
const integer = (name: string, limit: number) => {
  const reason = `${name} must be a whole number from 1 to ${limit}`;
  return z.number({ error: `${name} must be a number` }).int(reason).min(1, reason).max(limit, reason);
};
const args = z.strictObject({
  code: z.string({ error: 'code is required' }).trim().min(1, 'code is required').max(SCRIPT_CODE_MAX, 'code is longer than 8000 characters'),
  minutes: integer('minutes', 1440), hours: integer('hours', 168).optional(),
}, { error: issue => issue.code === 'unrecognized_keys'
  ? `Unknown argument "${issue.keys[0]}"; a script takes code, minutes and hours` : 'args must be an object' });
export const parseScriptArgs: typeof API.parseScriptArgs = input => {
  const result = args.safeParse(input ?? {});
  return result.success ? { ok: true, args: { ...result.data, hours: result.data.hours ?? 24 } }
    : { ok: false, error: result.error.issues[0]?.message ?? "args do not match the script's params" };
};
const optional = z.string().optional();
const failure = z.object({ status: z.number().optional(), detail: optional, message: optional });
const info = z.object({ version: z.string() });
const created = z.object({ id: z.string().min(1) });
const listed = z.array(created.extend({ name: z.string(), time: z.object({ created: z.number() }) }).passthrough());
const automation = z.object({
  status: z.string(), lastOutput: optional, lastOutcome: optional,
  state: z.object({ wake: optional, error: optional }).passthrough().nullish().catch(null),
});
const refusal = z.object({ message: z.string().min(1) });
export const failureStatusOf: typeof API.failureStatusOf = cause => failure.safeParse(cause).data?.status;
export const openCodeRefusal: typeof API.openCodeRefusal = cause => {
  const details = failure.safeParse(cause).data;
  const data = z.json().safeParse(parseJson(details?.detail ?? '')).data;
  return refusal.safeParse(data).data?.message ?? details?.message ?? String(cause);
};
export const readOpenCodeVersion: typeof API.readOpenCodeVersion = async request =>
  info.safeParse(await request('/api/info', { method: 'GET' })).data?.version ?? null;
export const supportsScripts: typeof API.supportsScripts = version => version !== null && !isOpenCodeOlderThan(version, '2.4.0');
export const scriptsUnsupported: typeof API.scriptsUnsupported = version => version
  ? `Script waits need OpenCode 2.4.0 or newer; this one is ${version}`
  : 'Script waits need OpenCode, which could not be asked its version';
export const scriptAutomationName: typeof API.scriptAutomationName = owner => `OpenChamber script wait ${owner}`;
export const wrapScript = binding<typeof API.wrapScript>('waits.wrap');
const path = '/api/experimental/automation';
const payload = binding<(input: Parameters<typeof API.createScriptAutomation>[1], name: string, legacy: boolean) =>
  NonNullable<Parameters<API.ScriptAutomationRequest>[1]['body']>>('waits.automation');
const project = binding<(data: z.output<typeof automation>, raw: Awaited<ReturnType<API.ScriptAutomationRequest>>,
  history: typeof scriptHistoryOf, max: number) => API.ScriptCheck>('waits.checkScript');
export const createScriptAutomation: typeof API.createScriptAutomation = async (request, input) => {
  const body = payload(input, scriptAutomationName(input.owner), isOpenCodeOlderThan(input.version, '2.6.0'));
  const response = created.safeParse(await request(path, { method: 'POST', body }));
  if (!response.success) throw new Error("OpenCode created the script's automation but did not name it");
  return response.data.id;
};
export const checkScriptAutomation: typeof API.checkScriptAutomation = async (request, id) => {
  let raw;
  try { raw = await request(`${path}/${encodeURIComponent(id)}`, { method: 'GET' }); }
  catch (error) {
    if (failureStatusOf(error) !== 404) throw error;
    return { kind: 'ended', reason: 'its automation was deleted in OpenCode' };
  }
  const data = automation.safeParse(raw).data;
  if (!data) throw new Error("OpenCode answered the script's automation with something OpenChamber could not read");
  return project(data, raw, scriptHistoryOf, WAIT_SUMMARY_MAX);
};
export const removeScriptAutomation: typeof API.removeScriptAutomation = async (request, id) => {
  try { await request(`${path}/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  catch (error) { if (failureStatusOf(error) !== 404) throw error; }
};
export const listScriptAutomations: typeof API.listScriptAutomations = async (request, owner) => {
  const rows = listed.safeParse(await request(path, { method: 'GET' })).data;
  if (!rows) throw new Error('OpenCode listed its automations in a shape OpenChamber could not read');
  return rows.filter(row => row.name === scriptAutomationName(owner));
};
