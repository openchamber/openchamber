import { brief, differences } from '../../compare.ts';
import type { Diff } from '../../compare.ts';
import type { Server } from '../../stand.ts';
import type { Json, Scene } from '../types.ts';
import type { EventItem } from './events.ts';
import type { SideReply } from './request.ts';
import { parseSnapshot } from './sandbox.ts';
import { normalizeJsonExtra, normalizeStringExtra, normalizeText, normalizeValue, type SceneIds } from './normalize.ts';
import { touchedData, type StoreRecords } from './data.ts';
import { parseJson } from './json.ts';

export type RawDiff = { rawName: string; old: Json; now: Json };
export type DiffRecord = { scene: string; step: number; request: string; name: string; old: Json; now: Json };

const rawBrief = (value: Json | undefined) => brief(value);

const statusKind = (status: number) => status === 0 ? 'no answer' : status < 400 ? 'answered' : status < 500 ? '4xx' : '5xx';

export const diffStatus = (statusOld: number, statusNow: number): RawDiff => ({
  rawName: `status: ${statusKind(statusOld)} -> ${statusKind(statusNow)}`,
  old: statusOld, now: statusNow,
});

export const diffBody = (oldReply: SideReply, nowReply: SideReply): RawDiff[] => {
  const out: RawDiff[] = [];
  if (oldReply.text !== nowReply.text) out.push({
    rawName: `answer type: ${oldReply.text ? 'plain text' : 'JSON'} -> ${nowReply.text ? 'plain text' : 'JSON'}`,
    old: oldReply.text ? brief(oldReply.body) : 'JSON',
    now: nowReply.text ? brief(nowReply.body) : 'JSON',
  });
  const temp: Diff[] = [];
  differences('answer', oldReply.body, nowReply.body, temp);
  for (const item of temp) out.push({ rawName: item.name, old: item.old, now: item.now });
  return out;
};

export const diffHeaders = (oldHeaders: Record<string, string>, nowHeaders: Record<string, string>): RawDiff[] => {
  const out: RawDiff[] = [];
  for (const name of [...new Set([...Object.keys(oldHeaders), ...Object.keys(nowHeaders)])].sort()) {
    const a = oldHeaders[name];
    const b = nowHeaders[name];
    if (a === b) continue;
    const what = a === undefined ? 'nothing -> present' : b === undefined ? 'present -> nothing' : 'differs';
    out.push({ rawName: `header ${name}: ${what}`, old: a ?? '<absent>', now: b ?? '<absent>' });
  }
  return out;
};

export const diffSnapshot = (oldText: string, nowText: string): RawDiff[] => {
  const oldSections = parseSnapshot(normalizeStringExtra(oldText));
  const nowSections = parseSnapshot(normalizeStringExtra(nowText));
  if (oldSections.size === 0 && nowSections.size === 0 && oldText !== nowText) {
    return [{ rawName: 'snapshot differs', old: rawBrief(oldText), now: rawBrief(nowText) }];
  }
  const out: RawDiff[] = [];
  const headings = new Set([...oldSections.keys(), ...nowSections.keys()]);
  for (const heading of headings) {
    const a = oldSections.get(heading);
    const b = nowSections.get(heading);
    if (a === b) continue;
    const what = a === undefined ? 'missing -> present' : b === undefined ? 'present -> missing' : 'differs';
    out.push({ rawName: `snapshot ${heading}: ${what}`, old: a === undefined ? '<absent>' : rawBrief(a), now: b === undefined ? '<absent>' : rawBrief(b) });
  }
  return out;
};

export const diffData = (stores: StoreRecords, oldChanged: Record<string, Json>, nowChanged: Record<string, Json>, oldServer: Server, targetServer: Server, oldIds?: SceneIds, nowIds?: SceneIds): RawDiff[] => {
  const out: RawDiff[] = [];
  for (const name of [...new Set([...Object.keys(oldChanged), ...Object.keys(nowChanged)])].sort()) {
    const a = Object.hasOwn(oldChanged, name) ? oldChanged[name] : touchedData(stores, oldServer, name, oldIds);
    const b = Object.hasOwn(nowChanged, name) ? nowChanged[name] : touchedData(stores, targetServer, name, nowIds);
    const temp: Diff[] = [];
    if (a === undefined || b === undefined) {
      if (a === b) continue;
      out.push({ rawName: `data ${name}: ${a === undefined ? 'absent' : 'present'} -> ${b === undefined ? 'absent' : 'present'}`, old: a === undefined ? '<absent>' : rawBrief(a), now: b === undefined ? '<absent>' : rawBrief(b) });
    } else {
      differences(`data ${name}`, a, b, temp);
      for (const item of temp) out.push({ rawName: item.name, old: item.old, now: item.now });
    }
  }
  return out;
};

export const diffEvents = (oldEvents: EventItem[], nowEvents: EventItem[], oldServer: Server, targetServer: Server, oldIds?: SceneIds, nowIds?: SceneIds): RawDiff[] => {
  const a = oldEvents.map((item) => normalizeValue(item.value, oldServer, oldIds));
  const b = nowEvents.map((item) => normalizeValue(item.value, targetServer, nowIds));
  const temp: Diff[] = [];
  differences('events', a, b, temp);
  return temp.map((item) => ({ rawName: item.name, old: item.old, now: item.now }));
};

const backgroundOpenCodePaths = new Set(['/api/session/active', '/api/event', '/api/info', '/api/session', '/api/experimental/automation', '/api/project', '/api/plugin']);

export const sentFromStub = (entries: Array<Record<string, Json>>, server: Server, ids?: SceneIds): string[] => entries.filter((entry) => {
  const method = String(entry.method ?? '').toUpperCase();
  const rawPath = String(entry.path ?? '');
  const pathname = rawPath.split('?')[0] ?? '';
  return !(method === 'GET' && backgroundOpenCodePaths.has(pathname));
}).map((entry) => {
  const method = String(entry.method ?? '');
  const rawPath = String(entry.path ?? '');
  const body = String(entry.body ?? '');
  let normalizedBody = '';
  if (body) {
    try { normalizedBody = JSON.stringify(normalizeJsonExtra(parseJson(body), ids)); }
    catch { normalizedBody = normalizeText(body, server, ids); }
  }
  const normalizedMethod = normalizeText(method, server, ids);
  const normalizedPath = normalizeText(rawPath, server, ids);
  return `${normalizedMethod} ${normalizedPath}${body ? ` ${normalizedBody}` : ''}`;
}).sort();

export const diffOpenCode = (oldSent: string[], nowSent: string[]): RawDiff[] => {
  if (oldSent.length === nowSent.length && oldSent.every((item, i) => item === nowSent[i])) return [];
  return [{ rawName: 'opencode requests differ', old: oldSent.join(' | ') || '<none>', now: nowSent.join(' | ') || '<none>' }];
};

export const rawDiffsToRecords = (scene: Scene, stepIndex: number, request: string, address: string, raw: RawDiff[]): DiffRecord[] => raw.map((item) => ({
  scene: scene.id, step: stepIndex, request, name: `${address} ${item.rawName}`, old: item.old, now: item.now,
}));
