import path from 'node:path';
import { binding } from '../../native.js';
import { findWorktreeRoot, getAncestors } from './config-files.js';
import { listMcpConfigs } from './mcp.js';
import { isManagedSkillPath, type ListedSkill } from './skills.js';
import type * as API from '../../../contracts/lib/opencode/opencode-skill-read.js';

const project = binding<(payload: unknown[], machineOnly: unknown, servers: () => Set<string>,
  managed: typeof isManagedSkillPath, resolve: typeof path.resolve, separator: string, roots: string[]) => ListedSkill[]>('core.skillsWire');
export const createOpenCodeSkillReader: typeof API.createOpenCodeSkillReader = ({ getOpenCodePort, openCodeClient }) =>
  async (directory, req) => {
    if (!getOpenCodePort()) return null;
    try {
      const response = await openCodeClient(directory).skill.list();
      if (!Array.isArray(response?.data)) return null;
      const ancestors = directory ? getAncestors(directory, findWorktreeRoot(directory) || directory) : [];
      const roots = ancestors.flatMap(parent => ['.opencode', '.claude/skills', '.agents/skills'].map(child => path.resolve(parent, child)));
      const servers = () => {
        const cwd = response.location?.directory;
        return new Set(cwd ? listMcpConfigs(cwd).filter(server => server.scope === 'user')
          .map(server => server.name.replace(/[/\\]/g, encodeURIComponent)) : []);
      };
      return project(response.data, req.query.machineOnly, servers, isManagedSkillPath, path.resolve, path.sep, roots);
    } catch (error) {
      console.error('Failed to list OpenCode skills:', error);
      return null;
    }
  };
