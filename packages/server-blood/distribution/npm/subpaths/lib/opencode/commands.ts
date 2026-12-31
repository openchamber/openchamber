import { existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/opencode/commands.js';
import * as config from './config-files.js';
import * as markdown from './markdown-files.js';
import * as codec from './config-v2.js';

const io = {
  ...config, ...markdown, ...codec, existsSync, unlinkSync,
  decode: codec.toCommandEntity, legacy: codec.isLegacyCommandFrontmatter,
  locate(name: string, dir: string | null, _cache: unknown, local = false) {
    if (local && !dir) return { exists: false, path: null };
    const roots = dir ? config.getAncestors(dir, config.findWorktreeRoot(dir) || resolve(dir))
      .map(base => join(base, '.opencode')) : [config.OPENCODE_CONFIG_DIR];
    for (const root of roots) {
      for (const part of ['commands', 'command']) {
        const path = join(root, part, `${name}.md`);
        if (existsSync(path)) return { exists: true, path };
      }
    }
    return { exists: false, path: join(dir ? join(dir, '.opencode', 'commands') : config.COMMAND_DIR, `${name}.md`) };
  },
  writeMarkdown(path: string, entity: unknown) {
    const { fields, template } = codec.fromCommandEntity(entity);
    mkdirSync(dirname(path), { recursive: true });
    markdown.writeMdFile(path, fields, template);
  },
};
const entity = binding<<T>(ports: typeof io, section: 'commands', op: string, ...args: unknown[]) => T>('config.entity');
export const getCommandConfig: typeof API.getCommandConfig = (name, dir) => entity(io, 'commands', 'read', name, dir);
export const getCommandSources: typeof API.getCommandSources = (name, dir) => entity(io, 'commands', 'sources', name, dir);
export const createCommand: typeof API.createCommand = (name, value, dir, scope) => entity(io, 'commands', 'create', name, dir, value, scope);
export const updateCommand: typeof API.updateCommand = (name, value, dir) => entity(io, 'commands', 'update', name, dir, value);
export const deleteCommand: typeof API.deleteCommand = (name, dir) => entity(io, 'commands', 'delete', name, dir);
