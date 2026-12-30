import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { Kind, parse, type SelectionSetNode } from 'graphql/language/index.js';
import { z } from 'zod';
import type { EnvironmentRuntime } from '../environment/runtime.js';
import type { JsonObject } from '../magic-prompts/runtime.js';
import { SHELL_LOCATION_VARIABLES, SHELL_TARGET_OVERRIDE } from './plugin-contract.js';

type LocalReadKind = 'source' | 'git-status' | 'git-diff' | 'git-log';
type ReadBinding = { root: string; version: string };
export type HookReadScope =
  | { kind: 'pull-request' | 'workflow'; target: string; number: number }
  | { kind: LocalReadKind; target: string; binding: ReadBinding };

export const READ_TARGET_OVERRIDE = new RegExp(
  `${SHELL_TARGET_OVERRIDE.source}|^GIT_(?:(?:LITERAL|GLOB|NOGLOB|ICASE)_PATHSPECS|CEILING_DIRECTORIES|DISCOVERY_ACROSS_FILESYSTEM|IMPLICIT_WORK_TREE|GRAFT_FILE|SHALLOW_FILE|NO_REPLACE_OBJECTS|REPLACE_REF_BASE)$`, 'i',
);

function githubTarget(kind: 'pull-request' | 'workflow', target: string, number: string): HookReadScope | undefined {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9-]*\/[\w][\w.-]*$/.test(target) || !/^[1-9]\d{0,14}$/.test(number)) return;
  return { kind, target, number: Number(number) };
}

function onlyField(set: SelectionSetNode | undefined, name: string) {
  if (set?.selections.length !== 1) return;
  const field = set.selections[0];
  if (field?.kind === Kind.FIELD && field.name.value === name && !field.alias && !field.directives?.length) return field;
}

const prFields = new Set([
  'id', 'databaseId', 'url', 'number', 'title', 'body', 'state', 'merged', 'mergedAt', 'createdAt', 'updatedAt',
  'mergeable', 'mergeStateStatus', 'isDraft', 'headRefOid', 'baseRefOid', 'headRefName', 'baseRefName',
  'reviewDecision', 'mergeCommit', 'oid', 'reviewThreads', 'reviews', 'comments', 'totalCount', 'nodes',
  'isResolved', 'isOutdated', 'path', 'line', 'viewerDidAuthor', 'author', 'login', 'submittedAt',
  'originalLine', 'startLine', 'originalStartLine', 'diffSide', 'outdated', 'publishedAt', 'lastEditedAt',
]);
const workflowFields = new Set(['status', 'conclusion', 'workflowName', 'databaseId', 'url', 'createdAt', 'updatedAt', 'headSha']);

function reviewFields(set: SelectionSetNode, depth = 0): boolean {
  return depth < 10 && set.selections.every(field => field.kind === Kind.FIELD
    && prFields.has(field.name.value) && !field.alias && !field.directives?.length
    && (!field.arguments?.length || (field.arguments.length === 1 && field.arguments.every(arg =>
      ['first', 'last'].includes(arg.name.value) && arg.value.kind === Kind.INT && /^(?:[1-9]\d?|100)$/.test(arg.value.value))))
    && (!field.selectionSet || reviewFields(field.selectionSet, depth + 1)));
}

function graphQLRead(query: string): HookReadScope | undefined {
  try {
    const { definitions } = parse(query, { noLocation: true, maxTokens: 1200 });
    const op = definitions[0];
    if (definitions.length !== 1 || op?.kind !== Kind.OPERATION_DEFINITION || op.operation !== 'query'
      || op.variableDefinitions?.length || op.directives?.length) return;
    const repo = onlyField(op.selectionSet, 'repository');
    if (repo?.arguments?.length !== 2) return;
    const owner = repo.arguments.find(arg => arg.name.value === 'owner')?.value;
    const name = repo.arguments.find(arg => arg.name.value === 'name')?.value;
    const pr = onlyField(repo.selectionSet, 'pullRequest');
    if (owner?.kind !== Kind.STRING || name?.kind !== Kind.STRING || pr?.arguments?.length !== 1
      || pr.arguments[0]?.name.value !== 'number' || pr.arguments[0].value.kind !== Kind.INT
      || !pr.selectionSet || !reviewFields(pr.selectionSet)) return;
    return githubTarget('pull-request', `${owner.value}/${name.value}`, pr.arguments[0].value.value);
  } catch {
    return;
  }
}

function githubRead(command: string): HookReadScope | undefined {
  const view = /^gh (pr|run) view (\d+) (?:--repo|-R) ([\w./-]+)(?: --json ([a-zA-Z,]+))?$/.exec(command);
  if (view?.[3] && view[2]) {
    const workflow = view[1] === 'run';
    if (workflow && !view[4]) return;
    if (view[4]?.split(',').some(field => !(workflow ? workflowFields : prFields).has(field))) return;
    return githubTarget(workflow ? 'workflow' : 'pull-request', view[3], view[2]);
  }
  const rest = /^gh api \/?repos\/([\w.-]+\/[\w.-]+)\/pulls\/(\d+)(?:\/(?:comments|reviews))?$/.exec(command);
  if (rest?.[1] && rest[2]) return githubTarget('pull-request', rest[1], rest[2]);
  const graphql = /^gh api graphql (?:-f|--raw-field) query='([^'\\#]+)'(?: --jq '([a-zA-Z0-9 ._:/{}[\](),|=!<>+?"-]+)')?$/.exec(command);
  if (graphql?.[2] && /\b(?:env|inputs?|import|include|module)\b/.test(graphql[2])) return;
  if (graphql?.[1]) return graphQLRead(graphql[1]);
}

const sensitivePath = /(?:^|\/)\.|secret|credential|password|token|private[-_]?key|(?:^|\/)id_(?:rsa|ed25519)|\.(?:pem|key|p12)$/i;

function gitRead(command: string) {
  const [binary, action, ...args] = command.split(' ');
  if (binary !== 'git') return;
  const boundary = args.indexOf('--');
  const flags = boundary < 0 ? args : args.slice(0, boundary);
  const file = boundary < 0 ? undefined : args[boundary + 1];
  if (boundary >= 0) {
    if (!file || args.length !== boundary + 2 || !/^[a-zA-Z0-9_][\w./-]*$/.test(file)
      || !sourceExtension.test(file)) return;
  } else if (action !== 'status') return;
  if (action === 'status' && flags.every(flag => ['-s', '-sb', '--short', '--branch', '--porcelain'].includes(flag))) {
    return { kind: 'git-status', file } as const;
  }
  if (action === 'diff' && flags.every(flag => ['--stat', '--name-only', '--name-status', '--staged', '--cached', '--check'].includes(flag))) {
    return { kind: 'git-diff', file } as const;
  }
  if (action === 'log' && flags.every(flag => /^(?:--oneline|--stat|--name-only|--no-merges|-\d{1,3})$/.test(flag))) {
    return { kind: 'git-log', file } as const;
  }
}

const sourceExtension = /\.(?:[cm]?[jt]sx?|py|rs|go|java|kt|swift|cpp|h|css|html|md|mdx)$/i;
const readInput = z.strictObject({
  path: z.string().regex(sourceExtension), offset: z.int().positive().optional(), limit: z.int().positive().optional(),
});
const shellInput = z.strictObject({
  command: z.string().max(8000).regex(/^[ -~]+$/),
  description: z.string().optional(), workdir: z.string().optional(),
  timeout: z.int().nonnegative().optional(), background: z.literal(false).optional(),
});

const probeDependencies = { fs, path, execFile, createHash };

export async function inspectLocalRead(
  { fs, path, execFile, createHash }: typeof probeDependencies,
  root: string, kind: LocalReadKind | 'exact', file: string | undefined, env: NodeJS.ProcessEnv,
): Promise<ReadBinding | undefined> {
  const hash = (parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  const identity = async (location: string, directory?: boolean) => {
    if (await fs.realpath(location) !== location) throw new Error('Indirect read target');
    const entry = await fs.lstat(location, { bigint: true });
    if ((!entry.isDirectory() && !entry.isFile()) || (directory !== undefined && entry.isDirectory() !== directory)) {
      throw new Error('Wrong read target type');
    }
    const id = `${entry.dev}:${entry.ino}:${entry.birthtimeNs}`;
    return entry.isDirectory() ? id : `${id}:${entry.size}:${entry.ctimeNs}:${entry.mtimeNs}`;
  };
  const git = (cwd: string, ...args: string[]) => new Promise<string>((resolve, reject) => {
    execFile('git', ['-C', cwd, '-c', 'core.fsmonitor=false', ...args], {
      env: {
        PATH: env.PATH, HOME: env.HOME, XDG_CONFIG_HOME: env.XDG_CONFIG_HOME,
        GIT_CONFIG_GLOBAL: env.GIT_CONFIG_GLOBAL, GIT_CONFIG_NOSYSTEM: env.GIT_CONFIG_NOSYSTEM,
        GIT_OPTIONAL_LOCKS: '0', GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0',
      },
      timeout: 3000, maxBuffer: 64 * 1024, encoding: 'utf8',
    }, (error, stdout) => error ? reject(error) : resolve(stdout));
  });
  try {
    if (kind === 'exact') {
      if (!file) return;
      const directory = await fs.realpath(root);
      const project = hash([directory, await identity(directory, true)]);
      const target = await fs.realpath(path.resolve(root, file)).catch(error => {
        if (error?.code !== 'ENOENT') throw error;
        return null;
      });
      return { root: project, version: target ? hash([target, await identity(target)]) : '' };
    }
    const rootId = await identity(root, true);
    const project = [rootId];
    const version: string[] = [];
    const absolute = file && path.resolve(root, file);
    const relative = absolute && path.relative(root, absolute);
    if (!relative && kind !== 'git-status') return;
    if (relative && (path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`))) return;
    const fileId = absolute && await identity(absolute, false);
    if (absolute && fileId) version.push(absolute, fileId);
    if (kind !== 'source') {
      const marker = path.join(root, '.git');
      const linked = (await fs.lstat(marker)).isFile();
      const markerId = await identity(marker, !linked);
      project.push(markerId);
      const result = await git(absolute ? path.dirname(absolute) : root, 'rev-parse', '--is-inside-work-tree',
        '--show-toplevel', '--absolute-git-dir', '--path-format=absolute', '--git-common-dir', '--revs-only', 'HEAD');
      const [inside, top, admin, common, head = '', ...rest] = result.replace(/\n$/, '').split('\n');
      if (inside !== 'true' || top !== root || !admin || !common || rest.length || (head && !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(head))) return;
      if (linked) {
        if (path.dirname(admin) !== path.join(common, 'worktrees')) return;
        const backlink = path.join(admin, 'gitdir');
        const entry = await fs.lstat(backlink);
        if (!entry.isFile() || entry.size > 8192) return;
        const target = (await fs.readFile(backlink, 'utf8')).replace(/\r?\n$/, '');
        if (await fs.realpath(path.isAbsolute(target) ? target : `${admin}/${target}`) !== marker) return;
        project.push(await identity(admin, true), await identity(common, true));
      } else if (admin !== marker || common !== marker) return;
      version.push(head, await identity(path.join(admin, 'HEAD'), false));
      if (relative && absolute) {
        if (kind === 'git-log') {
          if (head && await git(root, 'rev-list', '--full-history', '-1', head, '--', `:(top,glob)${relative}/**`)) return;
        } else {
          if (head && (await git(root, 'ls-tree', '-z', head, '--', relative)).startsWith('040000 ')) return;
          const index = await git(root, 'ls-files', '--stage', '-z', '--', relative);
          if (index.split('\0').some(line => line && line.slice(line.indexOf('\t') + 1) !== relative)) return;
          version.push(index);
        }
        if (await identity(absolute, false) !== fileId) return;
      }
      if (await identity(root, true) !== rootId || await identity(marker, !linked) !== markerId) return;
    }
    return { root: hash(project), version: hash(version) };
  } catch {
    return;
  }
}

async function localRead(kind: LocalReadKind, file: string | undefined, root: string, env: NodeJS.ProcessEnv): Promise<HookReadScope | undefined> {
  if (file !== undefined) {
    if (!file || file.startsWith('~') || file.includes(':') || file.split(/[\\/]/).includes('..')) return;
    const relative = path.relative(root, path.resolve(root, file));
    if (path.isAbsolute(relative) || sensitivePath.test(relative.split(path.sep).join('/'))) return;
  }
  const binding = await inspectLocalRead(probeDependencies, root, kind, file, env);
  if (binding) return { kind, target: root, binding };
}

export async function classifyHookRead(
  data: JsonObject,
  directory: string | null,
  agentShellVariableNames?: EnvironmentRuntime['agentShellVariableNames'],
  env: NodeJS.ProcessEnv = process.env,
  workingDirectory = directory,
): Promise<HookReadScope | undefined> {
  if (!directory || !path.isAbsolute(directory) || directory !== path.resolve(directory) || directory === path.parse(directory).root) return;
  const tool = data.tool_name;
  if (tool === 'read') {
    const input = readInput.safeParse(data.tool_input);
    if (input.success) return localRead('source', input.data.path, directory, env);
    return;
  }
  if ((tool !== 'shell' && tool !== 'bash') || process.platform === 'win32') return;
  const input = shellInput.safeParse(data.tool_input);
  if (!input.success) return;
  const { command, workdir } = input.data;
  if (workdir !== undefined && workdir !== directory) return;
  if (agentShellVariableNames) {
    const names = await agentShellVariableNames(directory).catch(() => null);
    if (!names || names.some(name => READ_TARGET_OVERRIDE.test(name) || SHELL_LOCATION_VARIABLES.includes(name.toUpperCase()))) return;
  }
  if (command.startsWith('gh ')) return githubRead(command);
  const scope = gitRead(command);
  if (!scope || workingDirectory !== directory || Object.keys(env).some(name => READ_TARGET_OVERRIDE.test(name)
    && name !== 'GIT_CONFIG_NOSYSTEM' && !(name === 'GIT_CONFIG_GLOBAL' && env[name] === '/dev/null'))) return;
  return localRead(scope.kind, scope.file, directory, env);
}
