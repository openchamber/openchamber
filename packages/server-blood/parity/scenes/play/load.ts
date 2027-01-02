import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { Canon, CanonEntry, Json, Scene, Step } from '../types.ts';
import { isObject } from './json.ts';

type StringMap = Record<string, string>;

const isStringMap = (value: Json | undefined): value is StringMap & Json => isObject(value) && Object.values(value).every((item) => typeof item === 'string');

const STEP_STRING_KEYS = ['method', 'path', 'raw', 'type', 'who', 'sh', 'start', 'join'];
const STEP_MAP_KEYS = ['query', 'headers', 'keep'];

const isStep = (value: Json | undefined): value is Step & Json => {
  if (!isObject(value)) return false;
  for (const key of STEP_STRING_KEYS) {
    const field = value[key];
    if (field !== undefined && typeof field !== 'string') return false;
  }
  for (const key of STEP_MAP_KEYS) {
    const field = value[key];
    if (field !== undefined && !isStringMap(field)) return false;
  }
  const until = value.until;
  if (until !== undefined && (!isObject(until) || typeof until.field !== 'string' || !Array.isArray(until.in))) return false;
  return true;
};

const isScene = (value: Json | undefined): value is Scene & Json => {
  if (!isObject(value)) return false;
  if (typeof value.id !== 'string' || typeof value.repo !== 'string') return false;
  const steps = value.steps;
  if (!Array.isArray(steps) || !steps.every((step) => isStep(step))) return false;
  if (Object.hasOwn(value, 'open') && value.open !== false) return false;
  if (Object.hasOwn(value, 'live') && value.live !== true) return false;
  return true;
};

const isCanonEntry = (value: Json | undefined): value is CanonEntry & Json => {
  if (!isObject(value) || typeof value.repo !== 'string') return false;
  const before = value.before;
  if (before !== undefined && (!Array.isArray(before) || !before.every((step) => isStep(step)))) return false;
  const query = value.query;
  if (query !== undefined && !isStringMap(query)) return false;
  return true;
};

export const loadModules = async (scenesDir: string): Promise<{ baseScenes: Map<string, Scene>; canon: Canon }> => {
  const moduleScenes: Scene[] = [];
  const canon: Canon = {};
  for (const file of readdirSync(scenesDir).filter((name) => /^git-.*\.ts$/.test(name)).sort()) {
    const mod: Json = await import(path.join(scenesDir, file));
    if (!isObject(mod)) continue;
    const scenes = mod.scenes;
    if (Array.isArray(scenes)) {
      for (const scene of scenes) {
        if (!isScene(scene)) throw new Error(`invalid scene in ${file}`);
        moduleScenes.push(scene);
      }
    }
    const entries = mod.canon;
    if (isObject(entries)) for (const [key, entry] of Object.entries(entries)) {
      if (!isCanonEntry(entry)) throw new Error(`invalid canon entry ${key} in ${file}`);
      if (Object.hasOwn(canon, key)) console.error(`run: warning: ${key} appears in more than one canon; keeping the last`);
      canon[key] = entry;
    }
  }
  const baseScenes = new Map<string, Scene>();
  for (const scene of moduleScenes) {
    if (!/^[A-Za-z0-9._-]+$/.test(scene.id)) throw new Error(`scene id must be a plain name: ${scene.id}`);
    if (baseScenes.has(scene.id)) throw new Error(`duplicate scene id ${scene.id}`);
    baseScenes.set(scene.id, scene);
  }
  return { baseScenes, canon };
};
