import type { JsonValue } from '@opencode/client';

import { getPathDiffs } from '../service.js';
import {
  QuickPushPlannerError,
  type QuickPushCommitPlan,
} from './types.js';
import {
  STRUCTURED_OUTPUT_UNSUPPORTED,
  generateQuickPushStructuredText,
  isQuickPushGenerationFailure,
  type QuickPushStructuredRequest,
  type QuickPushTextGenerator,
} from './generator.js';
import {
  isModelArray,
  isModelObject,
  isModelString,
  parseModelJson,
} from './model-json.js';

const COMMIT_DIFF_FILE_LIMIT = 30;
const COMMIT_DIFF_TOTAL_CHAR_LIMIT = 120_000;

const COMMIT_PLAN_SYSTEM_PROMPT = [
  '你是 git 提交助手，负责为一次快捷提交挑选文件并撰写提交信息。',
  '只输出一个 JSON 对象，不要输出任何其他内容，格式：{"files": ["<文件路径>"], "subject": "<提交信息>"}',
  'files 只能从给定的改动文件清单中选择，宁缺毋滥：与本次提交主题无关的文件不要选；发现疑似密钥、凭证或大文件时，files 返回空数组并停止提交。',
  'subject 遵循 Conventional Commits：<type>[scope]: <描述>；type 可选 feat、fix、test、docs、build、chore、ci、perf、refactor、revert、style，描述使用中文。',
].join('\n');

const COMMIT_PLAN_RESPONSE_SCHEMA: JsonValue = {
  type: 'object',
  additionalProperties: false,
  required: ['files', 'subject'],
  properties: {
    files: { type: 'array', items: { type: 'string' } },
    subject: { type: 'string' },
  },
};

export interface QuickPushFileDiffText {
  path: string;
  staged: string;
  unstaged: string;
}

export interface QuickPushCommitPlannerDeps {
  generateText: QuickPushTextGenerator;
  readDiffs: (directory: string, paths: string[]) => Promise<QuickPushFileDiffText[]>;
}

export interface QuickPushCommitPlannerInput {
  directory: string;
  changedFiles: string[];
  preferredProviderID?: string;
  preferredModelID?: string;
}

const EMPTY_PLAN: QuickPushCommitPlan = { files: [], subject: '' };

const readDiffTexts = async (directory: string, paths: string[]): Promise<QuickPushFileDiffText[]> => {
  if (paths.length === 0) return [];
  const [staged, unstaged] = await Promise.all([
    getPathDiffs(directory, { paths, staged: true }),
    getPathDiffs(directory, { paths, staged: false }),
  ]);
  const stagedByPath = new Map<string, string>();
  const unstagedByPath = new Map<string, string>();
  for (const result of staged) {
    if ('diff' in result && result.diff && result.path) {
      stagedByPath.set(result.path, result.diff);
    }
  }
  for (const result of unstaged) {
    if ('diff' in result && result.diff && result.path) {
      unstagedByPath.set(result.path, result.diff);
    }
  }
  return paths.map((path) => ({
    path,
    staged: stagedByPath.get(path) ?? '',
    unstaged: unstagedByPath.get(path) ?? '',
  }));
};

const defaultDeps: QuickPushCommitPlannerDeps = {
  generateText: generateQuickPushStructuredText,
  readDiffs: readDiffTexts,
};

export const buildQuickPushDiffPayload = (files: string[], diffTexts: QuickPushFileDiffText[]): string => {
  const limited = files.slice(0, COMMIT_DIFF_FILE_LIMIT);
  const diffByPath = new Map(diffTexts.map((item) => [item.path, item]));
  const chunks = limited.map((filePath) => {
    const entry = diffByPath.get(filePath);
    const text = [entry?.staged, entry?.unstaged]
      .filter((value): value is string => Boolean(value && value.trim()))
      .join('\n');
    return text || `--- ${filePath} (no textual diff available)`;
  });

  let total = '';
  for (const chunk of chunks) {
    if (total.length + chunk.length > COMMIT_DIFF_TOTAL_CHAR_LIMIT) {
      total += '\n[remaining diffs truncated]';
      break;
    }
    total += (total ? '\n\n' : '') + chunk;
  }
  if (files.length > limited.length) {
    total += `\n[${files.length - limited.length} more selected files omitted]`;
  }
  return total;
};

const normalizeCommitPlan = (text: string, changedFiles: string[]): QuickPushCommitPlan => {
  const record = parseModelJson(text);
  if (!isModelObject(record) || !isModelArray(record.files)) return EMPTY_PLAN;

  const subject = isModelString(record.subject) ? record.subject.trim() : '';
  if (!subject) return EMPTY_PLAN;

  const allowed = new Set(changedFiles);
  const files = Array.from(new Set(
    record.files
      .filter(isModelString)
      .map((value) => value.trim())
      .filter((value) => allowed.has(value)),
  ));
  if (files.length === 0) return EMPTY_PLAN;

  return { files, subject };
};

export const runQuickPushCommitPlanner = async (
  input: QuickPushCommitPlannerInput,
  overrides: Partial<QuickPushCommitPlannerDeps> = {},
): Promise<QuickPushCommitPlan> => {
  const changedFiles = Array.from(new Set(input.changedFiles.filter((path) => path.trim().length > 0)));
  if (changedFiles.length === 0) return EMPTY_PLAN;

  const deps: QuickPushCommitPlannerDeps = { ...defaultDeps, ...overrides };

  let diffTexts: QuickPushFileDiffText[];
  try {
    diffTexts = await deps.readDiffs(input.directory, changedFiles);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new QuickPushPlannerError('DIFF_READ_FAILED', `Failed to read diffs for quick push: ${detail}`, { cause: error });
  }

  const prompt = [
    '改动文件清单：',
    ...changedFiles.map((file) => `- ${file}`),
    '',
    '改动内容 diff：',
    buildQuickPushDiffPayload(changedFiles, diffTexts),
  ].join('\n');

  const request: QuickPushStructuredRequest = {
    system: COMMIT_PLAN_SYSTEM_PROMPT,
    prompt,
    directory: input.directory,
    responseSchema: COMMIT_PLAN_RESPONSE_SCHEMA,
  };
  if (input.preferredProviderID) request.preferredProviderID = input.preferredProviderID;
  if (input.preferredModelID) request.preferredModelID = input.preferredModelID;

  let text: string;
  try {
    text = await deps.generateText(request);
  } catch (error) {
    const failure = isQuickPushGenerationFailure(error) ? error : undefined;
    if (failure?.code === STRUCTURED_OUTPUT_UNSUPPORTED) {
      const plainRequest: QuickPushStructuredRequest = {
        system: request.system,
        prompt: request.prompt,
        directory: request.directory,
      };
      if (request.preferredProviderID) plainRequest.preferredProviderID = request.preferredProviderID;
      if (request.preferredModelID) plainRequest.preferredModelID = request.preferredModelID;
      try {
        text = await deps.generateText(plainRequest);
      } catch (retryError) {
        const detail = retryError instanceof Error ? retryError.message : String(retryError);
        throw new QuickPushPlannerError('AI_COMMIT_PLAN_FAILED', `Quick push commit planning failed: ${detail}`, { cause: retryError });
      }
    } else {
      const detail = error instanceof Error ? error.message : String(error);
      throw new QuickPushPlannerError('AI_COMMIT_PLAN_FAILED', `Quick push commit planning failed: ${detail}`, { cause: error });
    }
  }

  return normalizeCommitPlan(text, changedFiles);
};
