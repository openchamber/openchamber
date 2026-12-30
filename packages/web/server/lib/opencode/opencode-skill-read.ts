import path from 'node:path';
import type { Request } from '../shared/http-contracts.js';
import { asNonEmptyString, isString } from '../shared/guards.js';
import { SKILL_SCOPE, findWorktreeRoot, getAncestors } from './config-files.js';
import { listMcpConfigs } from './mcp.js';
import type { createSkillClientFactory } from './skill-body.js';
import { isManagedSkillPath, type ListedSkill } from './skills.js';

interface WireSkill {
  autoinvoke?: boolean;
  id?: unknown;
  name?: unknown;
  path?: unknown;
  location?: unknown;
  description?: unknown;
  content?: unknown;
}
interface OpenCodeSkillReaderOptions {
  getOpenCodePort: () => number | null | undefined;
  openCodeClient: ReturnType<typeof createSkillClientFactory>;
}

const isPathInside = (candidatePath: string, parentPath: string | null | undefined) => {
  if (!candidatePath || !parentPath) return false;
  const normalizedCandidate = path.resolve(candidatePath);
  const normalizedParent = path.resolve(parentPath);
  return normalizedCandidate === normalizedParent || normalizedCandidate.startsWith(`${normalizedParent}${path.sep}`);
};

const inferSkillScopeAndSourceFromPath = (skillPath: string, projectAncestors: string[]) => {
  const resolvedPath = path.resolve(skillPath);
  const source: ListedSkill['source'] = resolvedPath.includes(`${path.sep}.agents${path.sep}skills${path.sep}`)
    ? 'agents'
    : resolvedPath.includes(`${path.sep}.claude${path.sep}skills${path.sep}`)
      ? 'claude'
      : 'opencode';

  const isProjectScoped = projectAncestors.some((ancestor) => {
    const candidates = [
      path.join(ancestor, '.opencode'),
      path.join(ancestor, '.claude', 'skills'),
      path.join(ancestor, '.agents', 'skills'),
    ];
    return candidates.some((candidate) => isPathInside(resolvedPath, candidate));
  });

  if (isProjectScoped) {
    return { scope: SKILL_SCOPE.PROJECT, source };
  }

  return { scope: SKILL_SCOPE.USER, source };
};

export const createOpenCodeSkillReader = ({ getOpenCodePort, openCodeClient }: OpenCodeSkillReaderOptions) => {
  return async (workingDirectory: string | null, req: Pick<Request, 'query'>) => {
    if (!getOpenCodePort()) {
      return null;
    }

    try {
      const response = await openCodeClient(workingDirectory).skill.list();
      const payload = response?.data;
      if (!Array.isArray(payload)) {
        return null;
      }

      const projectAncestors = workingDirectory ? getAncestors(workingDirectory, findWorktreeRoot(workingDirectory) || workingDirectory) : [];
      let globalMcpServers: Set<string> | undefined;
      return payload
        .map((item: WireSkill | null | undefined): ListedSkill | null => {
          const name = isString(item?.name) ? item.name.trim() : '';
          const rawLocation = isString(item?.path) ? item.path : (isString(item?.location) ? item.location : '');
          const location = rawLocation.startsWith('/builtin/') || rawLocation.startsWith('skill://') ? '<built-in>' : rawLocation;
          const description = isString(item?.description) ? item.description : '';
          const content = isString(item?.content) ? item.content : '';
          if (!name || !location) {
            return null;
          }
          const modelSkillId = item?.autoinvoke !== false && isString(item?.description)
            ? asNonEmptyString(item?.id) ?? name
            : undefined;
          if (location === '<built-in>') {
            const separator = name.indexOf(':');
            if (req.query.machineOnly === '1' && separator > 0) {
              if (!response.location?.directory) return null;
              globalMcpServers ??= new Set(listMcpConfigs(response.location.directory)
                .filter((server) => server.scope === 'user').map((server) => server.name.replace(/[/\\]/g, encodeURIComponent)));
              if (!globalMcpServers.has(name.slice(0, separator))) return null;
            }
            const builtIn: ListedSkill = {
              id: asNonEmptyString(item?.id) ?? name,
              name,
              path: location,
              scope: SKILL_SCOPE.USER,
              source: 'opencode',
              description,
              content,
            };
            if (modelSkillId) builtIn.modelSkillId = modelSkillId;
            return builtIn;
          }
          if (req.query.machineOnly === '1' && !isManagedSkillPath(location, null)) return null;
          const inferred = inferSkillScopeAndSourceFromPath(location, projectAncestors);
          const skill: ListedSkill = {
            name,
            path: location,
            scope: inferred.scope,
            source: inferred.source,
            description,
          };
          if (modelSkillId) skill.modelSkillId = modelSkillId;
          if (content) {
            skill.content = content;
          }
          return skill;
        })
        .filter((skill) => skill !== null);
    } catch (error) {
      console.error('Failed to list OpenCode skills:', error);
      return null;
    }
  };
};
