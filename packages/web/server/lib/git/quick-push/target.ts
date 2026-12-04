import type { JsonValue } from '@opencode/client';

import {
  QuickPushPlannerError,
  type QuickPushPushTarget,
} from './types.js';
import {
  STRUCTURED_OUTPUT_UNSUPPORTED,
  generateQuickPushStructuredText,
  isQuickPushGenerationFailure,
  type QuickPushStructuredRequest,
  type QuickPushTextGenerator,
} from './generator.js';
import {
  isModelObject,
  isModelString,
  parseModelJson,
} from './model-json.js';

const TRUNK_BRANCH_NAMES = new Set(['master', 'main']);

const isTrunkBranch = (branch: string): boolean => TRUNK_BRANCH_NAMES.has(branch.trim().toLowerCase());

const TARGET_SYSTEM_PROMPT = [
  '你是 git 推送助手，负责判断当前分支应该推送到哪个远端分支。规则：',
  '1. 如果跟踪的上游不是主干分支（master/main），且与当前工作主题相符，就推到跟踪的上游分支。',
  '2. 如果没有跟踪上游，或跟踪的上游是主干分支（master/main），而当前分支本身不是主干：说明这是刚从主干切出的功能分支，应推到与当前本地分支同名的远端分支（远端不存在时会自动创建）。',
  '3. 只有当前本地分支本身就是主干分支时，才可以推到主干分支。',
  'remote 必须从远端列表中选择。只输出一个 JSON 对象，不要输出任何其他内容，格式：{"remote": "<远端名>", "branch": "<远端分支名>"}',
].join('\n');

const TARGET_RESPONSE_SCHEMA: JsonValue = {
  type: 'object',
  additionalProperties: false,
  required: ['remote', 'branch'],
  properties: {
    remote: { type: 'string' },
    branch: { type: 'string' },
  },
};

export interface QuickPushTargetPlannerDeps {
  generateText: QuickPushTextGenerator;
}

export interface QuickPushTargetPlannerInput {
  directory: string;
  branch: string;
  tracking: string;
  remotes: string[];
  preferredProviderID?: string;
  preferredModelID?: string;
}

const defaultDeps: QuickPushTargetPlannerDeps = {
  generateText: generateQuickPushStructuredText,
};

export const validateQuickPushPushTarget = (
  target: QuickPushPushTarget,
  localBranch: string,
  remotes: string[],
): QuickPushPushTarget => {
  if (!remotes.includes(target.remote)) {
    throw new QuickPushPlannerError('UNKNOWN_REMOTE', `Push target remote is not a repository remote: ${target.remote}`);
  }
  if (isTrunkBranch(target.branch) && !isTrunkBranch(localBranch)) {
    throw new QuickPushPlannerError('UNSAFE_TRUNK_TARGET', `Feature branch cannot publish to ${target.branch}`);
  }
  return target;
};

const normalizePushTarget = (
  text: string,
  localBranch: string,
  remotes: string[],
): QuickPushPushTarget => {
  const record = parseModelJson(text);
  if (!isModelObject(record)) {
    throw new QuickPushPlannerError('INVALID_PUSH_TARGET', 'Push target response is not a JSON object');
  }

  const remote = isModelString(record.remote) ? record.remote.trim() : '';
  const branch = isModelString(record.branch) ? record.branch.trim() : '';
  if (!remote || !branch) {
    throw new QuickPushPlannerError('INVALID_PUSH_TARGET', 'Push target response is missing remote or branch');
  }

  return validateQuickPushPushTarget({ remote, branch }, localBranch, remotes);
};

export const runQuickPushTargetPlanner = async (
  input: QuickPushTargetPlannerInput,
  overrides: Partial<QuickPushTargetPlannerDeps> = {},
): Promise<QuickPushPushTarget> => {
  const deps: QuickPushTargetPlannerDeps = { ...defaultDeps, ...overrides };

  const prompt = [
    `当前本地分支：${input.branch || '(未知)'}`,
    `当前跟踪的上游：${input.tracking || '(无)'}`,
    `仓库的远端列表：${input.remotes.length > 0 ? input.remotes.join(', ') : '(无)'}`,
  ].join('\n');

  const request: QuickPushStructuredRequest = {
    system: TARGET_SYSTEM_PROMPT,
    prompt,
    directory: input.directory,
    responseSchema: TARGET_RESPONSE_SCHEMA,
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
      if (input.preferredProviderID) plainRequest.preferredProviderID = input.preferredProviderID;
      if (input.preferredModelID) plainRequest.preferredModelID = input.preferredModelID;
      try {
        text = await deps.generateText(plainRequest);
      } catch (retryError) {
        const detail = retryError instanceof Error ? retryError.message : String(retryError);
        throw new QuickPushPlannerError('AI_PUSH_TARGET_FAILED', `Quick push target planning failed: ${detail}`, { cause: retryError });
      }
    } else {
      const detail = error instanceof Error ? error.message : String(error);
      throw new QuickPushPlannerError('AI_PUSH_TARGET_FAILED', `Quick push target planning failed: ${detail}`, { cause: error });
    }
  }

  return normalizePushTarget(text, input.branch, input.remotes);
};
