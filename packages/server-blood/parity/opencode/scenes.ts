// Scenes of the OpenCode configuration group. Each starts from the same clean folders below /p:
// home, data, project (the open one) and whatever `files` adds.
import type { Json } from '../model.ts';
import { folders } from './folders.ts';
import { entities } from './entities.ts';
import { plugins } from './plugins.ts';
import { skills } from './skills.ts';
import { providers } from './providers.ts';
import { trust } from './trust.ts';
import { wire } from './wire.ts';
import { classifier } from './classifier.ts';

export type Step = { method: string; target: string; who?: 'owner' | 'none' | 'device' | 'hub'; body?: Json; raw?: string; headers?: Record<string, string>; settle?: number; first?: boolean };
// A file name ends with / for a folder, a text starts with "-> " for a link, null removes.
export type Scene = { id: string; files?: Record<string, string | null>; repos?: Record<string, Record<string, string>>; opencode?: Record<string, { status?: number; body: Json }>; wait?: number; steps: Step[] };
export const get = (target: string, more: Partial<Step> = {}): Step => ({ method: 'GET', target, ...more });
export const post = (target: string, body?: Json, more: Partial<Step> = {}): Step => ({ method: 'POST', target, body, ...more });
export const put = (target: string, body?: Json, more: Partial<Step> = {}): Step => ({ method: 'PUT', target, body, ...more });
export const patch = (target: string, body?: Json, more: Partial<Step> = {}): Step => ({ method: 'PATCH', target, body, ...more });
export const del = (target: string, body?: Json, more: Partial<Step> = {}): Step => ({ method: 'DELETE', target, body, ...more });
export const scenes: Scene[] = [...folders(), ...entities(), ...plugins(), ...skills(), ...providers(), ...trust(), ...wire(), ...classifier()];
