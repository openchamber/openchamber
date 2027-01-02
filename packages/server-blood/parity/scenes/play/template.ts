import type { Json, Scene, Step } from '../types.ts';
import { cloneJson, isObject, sameJson } from './json.ts';

export type Vars = Record<string, string>;

export const templateText = (text: string, vars: Vars): string => text.replace(/\{\{([A-Za-z0-9_.-]+)\}\}/g, (all, name: string) => {
  const replacement = vars[name];
  return Object.hasOwn(vars, name) && replacement !== undefined ? replacement : all;
});

export const templateJson = (value: Json, vars: Vars): Json => {
  if (typeof value === 'string') return templateText(value, vars);
  if (Array.isArray(value)) return value.map((item) => templateJson(item, vars));
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, templateJson(item, vars)]));
  return value;
};

export const expandStep = (step: Step, vars: Vars): Step => {
  const out: Step = { ...step };
  if (step.method !== undefined) out.method = step.method;
  if (step.path !== undefined) out.path = templateText(step.path, vars);
  if (step.query !== undefined) out.query = Object.fromEntries(Object.entries(step.query).map(([key, value]) => [templateText(key, vars), templateText(value, vars)]));
  if (step.body !== undefined) out.body = templateJson(step.body, vars);
  if (step.raw !== undefined) out.raw = templateText(step.raw, vars);
  if (step.type !== undefined) out.type = templateText(step.type, vars);
  if (step.headers !== undefined) out.headers = Object.fromEntries(Object.entries(step.headers).map(([key, value]) => [key, templateText(value, vars)]));
  if (step.sh !== undefined) out.sh = templateText(step.sh, vars);
  if (step.keep !== undefined) out.keep = { ...step.keep };
  if (step.until !== undefined) out.until = cloneJson(step.until);
  return out;
};

export const canonVars = (scene: Scene) => {
  const vars: Vars = {};
  vars.repo = `/p/s/${scene.id}/repo`;
  vars.root = `/p/s/${scene.id}`;
  vars.remote = `/p/s/${scene.id}/remote.git`;
  return vars;
};

export const fieldValue = (value: Json, field: string): Json | undefined => {
  const parts = field.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let current: Json | undefined = value;
  for (const part of parts) {
    if (current === undefined || current === null) return undefined;
    if (Array.isArray(current)) {
      const index = Number(part);
      if (!Number.isInteger(index)) return undefined;
      current = current[index];
    } else if (isObject(current)) {
      current = current[part];
    } else return undefined;
  }
  return current;
};

export const fieldMatches = (value: Json, until: { field: string; in: Json[] }): boolean => {
  const field = fieldValue(value, until.field);
  return until.in.some((item) => sameJson(field, item));
};

export const keepOrigin = (vars: Vars, name: string) => {
  const origin = /^https?:\/\/[^/]+/.exec(vars[name] ?? '')?.[0];
  if (origin) vars[`${name}_origin`] = origin;
};

export const keepValue = (value: Json | undefined): string => value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value);
