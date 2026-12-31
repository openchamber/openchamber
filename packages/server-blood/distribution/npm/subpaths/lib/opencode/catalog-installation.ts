import { basename } from 'node:path';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/opencode/catalog-installation.js';
import { readSkillInstallationId } from '../skills-catalog/installed-skill-files.js';
import { parseSkillRepoSource } from '../skills-catalog/source.js';
import { getSkillDirAt } from './skills.js';
import { asNonEmptyString } from '../shared/guards.js';

export const validSkillFolder: typeof API.validSkillFolder = name => name.length > 0 && basename(name) === name
  && name !== '.' && name !== '..' && !/[\\\0:]/.test(name);
const io = { validSkillFolder, readSkillInstallationId, parseSkillRepoSource, getSkillDirAt, asNonEmptyString,
  lower: (value?: string) => value?.toLowerCase() };
const catalog = binding<<T>(ports: typeof io, op: 'check' | 'match', ...args: unknown[]) => T>('config.catalog');
export const checkedInstallationId: typeof API.checkedInstallationId = (folder, expected) => catalog(io, 'check', folder, expected);
export const catalogInstallation: typeof API.catalogInstallation = (records, name, source, path, directory, discovered, repo) =>
  catalog(io, 'match', records, name, source, path, directory, discovered, repo);
