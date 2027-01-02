import type { Canon, CanonEntry, Scene, Step } from '../types.ts';
import { cloneJson, isObject } from './json.ts';
import { bodyPaths, canonStepFrom, deriveFieldVariants, getAt, mutateAt, slugPart } from './derive.ts';

export type SkippedScene = { scene: string; why: string };
export type RecordableSelection = { recordable: Scene[]; skipped: SkippedScene[] };

export const selectedDerivedScenes = (canon: Canon): Scene[] => {
  const out: Scene[] = [];
  const seen = new Set<string>();
  let serial = 0;
  const add = (key: string, entry: CanonEntry, kind: string, variant: string, step: Step, open: false | undefined = undefined) => {
    serial += 1;
    const space = key.indexOf(' ');
    const method = space > 0 ? key.slice(0, space).toUpperCase() : 'GET';
    const routePath = space > 0 ? key.slice(space + 1) : key;
    const id = `d${serial}_${slugPart(method + routePath, 26)}_${slugPart(variant, 26)}`;
    const marker = `${key}\0${(entry.before?.length ?? 0) > 0 ? 'one' : kind}`;
    if (seen.has(marker)) return;
    seen.add(marker);
    const scene: Scene = { id, repo: entry.repo, steps: [...(entry.before ? cloneJson(entry.before) : []), step] };
    if (open === false) scene.open = false;
    out.push(scene);
  };
  for (const [key, entry] of Object.entries(canon)) {
    const base = canonStepFrom(key, entry);
    const query = base.query ?? {};
    const queryFields = Object.keys(query);
    const body = entry.body;
    for (const field of queryFields) {
      const queryValue = query[field];
      for (const variant of deriveFieldVariants(queryValue, field)) {
        const nextQuery = { ...query };
        if (variant.label === 'missing') delete nextQuery[field];
        else nextQuery[field] = typeof variant.value === 'string' ? variant.value : JSON.stringify(variant.value ?? null);
        add(key, entry, `q-${variant.label}`, `q-${field}-${variant.label}`, { ...base, query: nextQuery });
      }
    }
    if (isObject(body)) {
      for (const at of bodyPaths(body)) {
        const found = getAt(body, at);
        if (!found) continue;
        const lastKey = at[at.length - 1];
        if (lastKey === undefined) continue;
        for (const variant of deriveFieldVariants(found.value, lastKey)) {
          const nextBody = mutateAt(body, at, variant.label === 'missing' ? 'delete' : 'set', variant.value);
          add(key, entry, `b-${variant.label}`, `b-${at.join('-')}-${variant.label}`, { ...base, body: nextBody });
        }
      }
      add(key, entry, 'b-extra-field', 'b-extra-field', { ...base, body: { ...cloneJson(body), parityUnknown: 1 } });
      const bodyText = JSON.stringify(body);
      add(key, entry, 'body-null', 'body-null', { ...base, body: null });
      add(key, entry, 'body-array', 'body-array', { ...base, body: [] });
      add(key, entry, 'body-string', 'body-string', { ...base, body: 'x' });
      add(key, entry, 'body-cut', 'body-cut', { ...base, raw: bodyText.slice(0, -1), type: 'application/json' });
      add(key, entry, 'body-no-type', 'body-no-type', { ...base, raw: bodyText });
      add(key, entry, 'body-empty', 'body-empty', { ...base, raw: '', type: 'application/json' });
      add(key, entry, 'q-extra-field', 'q-extra-field', { ...base, query: { ...query, parityUnknown: '1' } });
    } else if (queryFields.length > 0) {
      add(key, entry, 'q-extra-field', 'q-extra-field', { ...base, query: { ...query, parityUnknown: '1' } });
    }
    for (const who of ['none', 'device', 'hub'] as const) add(key, entry, `who-${who}`, `who-${who}`, { ...base, who });
    add(key, entry, 'open-false', 'open-false', base, false);
    const wrong = ['PATCH', 'PUT', 'DELETE', 'POST', 'GET', 'HEAD'].find((method) => method !== 'GET' && method !== base.method) ?? 'PATCH';
    add(key, entry, 'wrong-method', `wrong-method-${wrong}`, { ...base, method: wrong });
  }
  return out;
};

export const filterScenes = (allScenes: Scene[], only?: RegExp): Scene[] => allScenes.filter((scene) => {
  if (!only) return true;
  if (only.test(scene.id)) return true;
  return scene.steps.some((step) => only.test(`${step.method ?? ''} ${step.path ?? ''}`));
});

export const recordableScenes = (allScenes: Scene[], only?: RegExp): RecordableSelection => {
  const skipped: SkippedScene[] = [];
  const recordable: Scene[] = [];
  for (const scene of filterScenes(allScenes, only)) {
    const text = JSON.stringify(scene);
    if (scene.repo.startsWith('net_') || text.includes('127.0.0.1:18765')) { skipped.push({ scene: scene.id, why: 'HTTP remote server (socket)' }); continue; }
    if (scene.steps.some((step) => step.who === 'device' || step.who === 'hub')) { skipped.push({ scene: scene.id, why: 'device/hub token' }); continue; }
    if (scene.steps.some((step) => /\/api\/(openchamber\/events|event)\b/.test(step.path ?? '') || step.headers?.accept?.includes('event-stream'))) { skipped.push({ scene: scene.id, why: 'event stream' }); continue; }
    recordable.push(scene);
  }
  return { recordable, skipped };
};
