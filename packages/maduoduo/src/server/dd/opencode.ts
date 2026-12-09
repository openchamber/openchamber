import { OpenCode } from '@opencode/client';
import type { FormField, FormOption, FormValue, OpenCodeClient } from '@opencode/client';

const DEFAULT_TIMEOUT_MS = 15000;
const PROMPT_TIMEOUT_MS = 30000;
const COMPACT_TIMEOUT_MS = 3600000;

const isRecord = (value: unknown): value is Record<string, unknown> => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);

const errorMessage = (error: unknown, fallback: string): string => (
  isRecord(error) && typeof error.message === 'string' && error.message ? error.message : fallback
);

const statusOf = (error: unknown): number => {
  if (isRecord(error) && isRecord(error.cause) && typeof error.cause.status === 'number') {
    return error.cause.status;
  }
  return 0;
};

const stripTrailingSlash = (value: string): string => value.replace(/\/+$/, '');

const withTimeout = (timeoutMs: number, signal?: AbortSignal): AbortSignal => {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
};

export interface PromptModel {
  providerID: string;
  modelID: string;
}

export interface OpenCodeHttpResult {
  ok: boolean;
  status: number;
  error?: string;
  data: unknown;
}

export interface PromptPart {
  type: string;
  text?: string;
  [key: string]: unknown;
}

export type OpenCodeClientFactory = (options: {
  baseUrl: string;
  headers: Record<string, string>;
  fetch: typeof fetch;
}) => OpenCodeClient;

export interface OpenCodeHttpClientDeps {
  buildOpenCodeUrl?: (path: string, directory: string) => string;
  getOpenCodeAuthHeaders?: () => Record<string, string>;
  createClient?: OpenCodeClientFactory;
}

// The v2 prompt API carries only text; /dd stores models as the `provider/model`
// string, so normalize here before switching the session model.
export const normalizePromptModel = (model: unknown): PromptModel | null => {
  if (!model) return null;
  if (typeof model === 'string') {
    const trimmed = model.trim();
    const slash = trimmed.indexOf('/');
    if (slash <= 0 || slash === trimmed.length - 1) return null;
    return { providerID: trimmed.slice(0, slash), modelID: trimmed.slice(slash + 1) };
  }
  if (isRecord(model)) {
    const providerID = typeof model.providerID === 'string' ? model.providerID.trim() : '';
    const modelID = typeof model.modelID === 'string' ? model.modelID.trim() : '';
    if (providerID && modelID) return { providerID, modelID };
  }
  return null;
};

type PermissionDecision = 'once' | 'always' | 'reject';

const isPermissionDecision = (value: string): value is PermissionDecision => (
  value === 'once' || value === 'always' || value === 'reject'
);

interface CapturedModel {
  providerID: string;
  modelID: string;
  variant?: string;
}

interface LegacyPermissionRequest {
  id: string;
  sessionID: string;
  permission: string;
  patterns: string[];
  [key: string]: unknown;
}

interface LegacyQuestionOption {
  label: string;
  description?: string;
}

interface LegacyQuestion {
  header: string;
  question: string;
  options: LegacyQuestionOption[];
  multiple: boolean;
  key: string;
}

interface LegacyQuestionRequest {
  id: string;
  sessionID: string;
  title: string;
  questions: LegacyQuestion[];
}

const fieldOptions = (field: FormField): FormOption[] => {
  if ('options' in field && Array.isArray(field.options)) return field.options;
  return [];
};

const optionsFor = (field: FormField): LegacyQuestionOption[] => {
  if (field.type === 'boolean') return [{ label: '是' }, { label: '否' }];
  return fieldOptions(field).map((option) => (
    typeof option.description === 'string' && option.description
      ? { label: option.label, description: option.description }
      : { label: option.label }
  ));
};

const matchOptionValue = (field: FormField, value: string): string => {
  const options = fieldOptions(field);
  const matched = options.find((option) => option.value === value || option.label === value);
  return matched ? matched.value : value;
};

const fieldAnswer = (field: FormField, values: string[]): FormValue => {
  const first = values[0] ?? '';
  switch (field.type) {
    case 'boolean':
      return first === '是';
    case 'multiselect':
      return values.map((value) => matchOptionValue(field, value));
    case 'number':
    case 'integer': {
      const parsed = Number(first);
      return first.trim() !== '' && Number.isFinite(parsed) ? parsed : first;
    }
    case 'external':
      return first;
    case 'string':
      return fieldOptions(field).length > 0 ? matchOptionValue(field, first) : first;
    default:
      return first;
  }
};

const formSessionKey = (sessionId: string, directory: string): string => `${directory}|${sessionId}`;

// Thin client over the OpenCode 2.x typed API that OpenChamber already manages.
// Directory scoping rides the `x-opencode-directory` header (injected fetch), and
// URL/auth come from buildOpenCodeUrl/getOpenCodeAuthHeaders so it respects the
// embedded server's host, port, and Basic auth.
export const createOpencodeHttpClient = ({
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  createClient = OpenCode.make,
}: OpenCodeHttpClientDeps = {}) => {
  if (typeof buildOpenCodeUrl !== 'function' || typeof getOpenCodeAuthHeaders !== 'function') {
    throw new Error('createOpencodeHttpClient requires buildOpenCodeUrl and getOpenCodeAuthHeaders');
  }
  const buildUrl = buildOpenCodeUrl;
  const authHeaders = getOpenCodeAuthHeaders;

  const clients = new Map<string, OpenCodeClient>();
  // Per-session model captured before a /dd model switch; restored when the run
  // ends so a task never leaves the user's session on the dd-selected model.
  const previousModels = new Map<string, CapturedModel>();
  // Raw form fields per form id, needed to translate dd label/text answers into
  // the typed Form.Answer map.
  const formFields = new Map<string, FormField[]>();

  const makeDirectoryFetch = (directory: string): typeof fetch => (
    async (input, init) => {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      if (directory) headers.set('x-opencode-directory', encodeURIComponent(directory));
      return globalThis.fetch(input, { ...init, headers });
    }
  );

  const getClient = (directory?: string): OpenCodeClient => {
    const scope = directory || '';
    const baseUrl = stripTrailingSlash(buildUrl('', ''));
    const key = `${baseUrl}|${scope}`;
    const cached = clients.get(key);
    if (cached) return cached;
    const client = createClient({
      baseUrl,
      headers: { ...authHeaders() },
      fetch: makeDirectoryFetch(scope),
    });
    clients.set(key, client);
    return client;
  };

  const okResult = (data: unknown, status = 200): OpenCodeHttpResult => ({ ok: true, status, data });

  const failure = (error: unknown, fallback: string): OpenCodeHttpResult => ({
    ok: false,
    status: statusOf(error),
    error: errorMessage(error, fallback),
    data: null,
  });

  const capturePreviousModel = async (
    client: OpenCodeClient,
    sessionId: string,
    directory: string,
  ): Promise<void> => {
    const key = formSessionKey(sessionId, directory);
    try {
      const session = await client.session.get(
        { sessionID: sessionId },
        { signal: withTimeout(DEFAULT_TIMEOUT_MS) },
      );
      const model = session.model;
      if (model && typeof model.providerID === 'string' && model.providerID
        && typeof model.id === 'string' && model.id) {
        previousModels.set(key, {
          providerID: model.providerID,
          modelID: model.id,
          ...(typeof model.variant === 'string' && model.variant ? { variant: model.variant } : {}),
        });
        return;
      }
      previousModels.delete(key);
    } catch {
      previousModels.delete(key);
    }
  };

  const restoreSessionModel = async (sessionId: string, directory?: string): Promise<OpenCodeHttpResult> => {
    const key = formSessionKey(sessionId, directory || '');
    const captured = previousModels.get(key);
    if (!captured) return okResult(null, 204);
    previousModels.delete(key);
    try {
      await getClient(directory).session.switchModel({
        sessionID: sessionId,
        model: {
          providerID: captured.providerID,
          id: captured.modelID,
          ...(captured.variant ? { variant: captured.variant } : {}),
        },
      }, { signal: withTimeout(DEFAULT_TIMEOUT_MS) });
      return okResult(null, 204);
    } catch (error) {
      return failure(error, 'restore_model_failed');
    }
  };

  const isHealthy = async (): Promise<boolean> => {
    try {
      await getClient().server.info({ signal: withTimeout(5000) });
      return true;
    } catch {
      return false;
    }
  };

  const listProjects = async (): Promise<unknown[]> => {
    try {
      const projects = await getClient().project.list();
      return Array.isArray(projects) ? projects : [];
    } catch {
      return [];
    }
  };

  const listSessionsGlobal = async (limit = 500): Promise<unknown[]> => {
    try {
      const response = await getClient().session.list({ limit });
      return Array.isArray(response.data) ? response.data : [];
    } catch {
      return [];
    }
  };

  // Throwing variant for callers that must tell "upstream failed" apart from "no
  // sessions". `listSessionsGlobal` degrades to an empty list (it never throws), so a
  // caller that surfaces failures to the user cannot use it.
  const listSessionsGlobalOrThrow = async (
    limit = 500,
    { signal }: { signal?: AbortSignal } = {},
  ): Promise<unknown[]> => {
    const response = await getClient().session.list({ limit }, { signal });
    if (!Array.isArray(response.data)) throw new Error('list_sessions_failed');
    return response.data;
  };

  const listSessionsForDirectory = async (directory: string): Promise<unknown[]> => {
    try {
      const response = await getClient(directory).session.list({ directory });
      return Array.isArray(response.data) ? response.data : [];
    } catch {
      return [];
    }
  };

  const sessionStatus = async (directory?: string): Promise<Record<string, unknown>> => {
    try {
      const active = await getClient(directory).session.active();
      return isRecord(active) ? active : {};
    } catch {
      return {};
    }
  };

  const getSession = async (sessionId: string, directory?: string): Promise<unknown> => {
    try {
      return await getClient(directory).session.get({ sessionID: sessionId });
    } catch {
      return null;
    }
  };

  const createSession = async ({
    directory,
    parentID,
    title,
  }: { directory?: string; parentID?: string; title?: string } = {}): Promise<OpenCodeHttpResult> => {
    try {
      const session = await getClient(directory).session.create({
        parentID,
        title,
        ...(directory ? { location: { directory } } : {}),
      }, { signal: withTimeout(20000) });
      return okResult(session);
    } catch (error) {
      return failure(error, 'create_session_failed');
    }
  };

  const promptAsync = async (
    sessionId: string,
    { directory, model, parts, messageID, agent }: {
      directory?: string;
      model?: unknown;
      parts?: PromptPart[];
      messageID?: string;
      agent?: string;
    } = {},
  ): Promise<OpenCodeHttpResult> => {
    // A non-empty but unusable model must fail loudly: silently omitting it would
    // let OpenCode fall back to its own default, contradicting "use the model
    // the caller specified".
    const hasModelInput = model !== undefined
      && model !== null
      && (typeof model !== 'string' || model.trim() !== '');
    const normalizedModel = normalizePromptModel(model);
    if (hasModelInput && !normalizedModel) {
      return { ok: false, status: 0, error: 'invalid_model', data: null };
    }
    try {
      const client = getClient(directory);
      const text = Array.isArray(parts)
        ? parts
          .filter((part) => part.type === 'text' && typeof part.text === 'string')
          .map((part) => (typeof part.text === 'string' ? part.text : ''))
          .join('\n')
        : '';
      if (normalizedModel) {
        await capturePreviousModel(client, sessionId, directory || '');
        await client.session.switchModel({
          sessionID: sessionId,
          model: { providerID: normalizedModel.providerID, id: normalizedModel.modelID },
        }, { signal: withTimeout(PROMPT_TIMEOUT_MS) });
      }
      if (agent) {
        await client.session.switchAgent({ sessionID: sessionId, agent }, { signal: withTimeout(PROMPT_TIMEOUT_MS) });
      }
      const inbox = await client.session.prompt(
        { sessionID: sessionId, id: messageID, text },
        { signal: withTimeout(PROMPT_TIMEOUT_MS) },
      );
      return okResult(inbox);
    } catch (error) {
      return failure(error, 'prompt_failed');
    }
  };

  const summarize = async (
    sessionId: string,
    { directory, providerID, modelID }: { directory?: string; providerID?: string; modelID?: string } = {},
  ): Promise<OpenCodeHttpResult> => {
    try {
      const client = getClient(directory);
      if (providerID && modelID) {
        await client.session.switchModel({
          sessionID: sessionId,
          model: { providerID, id: modelID },
        }, { signal: withTimeout(PROMPT_TIMEOUT_MS) });
      }
      const compaction = await client.session.compact(
        { sessionID: sessionId },
        { signal: withTimeout(COMPACT_TIMEOUT_MS) },
      );
      return okResult(compaction);
    } catch (error) {
      return failure(error, 'summarize_failed');
    }
  };

  const abortSession = async (sessionId: string, directory?: string): Promise<OpenCodeHttpResult> => {
    try {
      const interruption = await getClient(directory).session.interrupt(
        { sessionID: sessionId },
        { signal: withTimeout(PROMPT_TIMEOUT_MS) },
      );
      return okResult(interruption);
    } catch (error) {
      return failure(error, 'abort_failed');
    }
  };

  const listMessages = async (
    sessionId: string,
    { directory, limit, signal }: { directory?: string; limit?: number; signal?: AbortSignal } = {},
  ): Promise<unknown[]> => {
    try {
      // Newest-first page, then reversed to keep the historical oldest-first
      // ordering that the run/report logic assumes.
      const page = await getClient(directory).message.list(
        { sessionID: sessionId, limit, order: 'desc' },
        { signal },
      );
      const data = Array.isArray(page.data) ? page.data : [];
      return data.length > 0 ? [...data].reverse() : [];
    } catch {
      return [];
    }
  };

  const listPermissions = async (directory?: string): Promise<unknown[]> => {
    const response = await getClient(directory).permission.request.list({
      location: directory ? { directory } : undefined,
    });
    const list = Array.isArray(response.data) ? response.data : [];
    return list.map((request): LegacyPermissionRequest => ({
      ...request,
      id: request.id,
      sessionID: request.sessionID,
      permission: request.action,
      patterns: request.resources,
    }));
  };

  const replyPermission = async (
    sessionId: string,
    requestId: string,
    reply: string,
    directory?: string,
  ): Promise<OpenCodeHttpResult> => {
    if (!isPermissionDecision(reply)) {
      return { ok: false, status: 0, error: 'invalid_decision', data: null };
    }
    // Failures propagate so callers only mark a permission resolved after OpenCode
    // accepted the decision (preserves the existing retry semantics).
    await getClient(directory).permission.reply({
      sessionID: sessionId,
      requestID: requestId,
      decision: reply,
    }, { signal: withTimeout(PROMPT_TIMEOUT_MS) });
    return okResult(null, 204);
  };

  const listQuestions = async (directory?: string): Promise<unknown[]> => {
    try {
      const response = await getClient(directory).form.list({
        location: directory ? { directory } : undefined,
      });
      const forms = Array.isArray(response.data) ? response.data : [];
      return forms.map((form): LegacyQuestionRequest => {
        formFields.set(form.id, form.fields);
        return {
          id: form.id,
          sessionID: form.sessionID,
          title: form.title,
          questions: form.fields.map((field) => ({
            header: typeof field.title === 'string' && field.title ? field.title : field.key,
            question: typeof field.description === 'string' ? field.description : '',
            options: optionsFor(field),
            multiple: field.type === 'multiselect',
            key: field.key,
          })),
        };
      });
    } catch {
      return [];
    }
  };

  const resolveFormFields = async (
    client: OpenCodeClient,
    sessionId: string,
    formId: string,
  ): Promise<FormField[] | null> => {
    const cached = formFields.get(formId);
    if (cached) return cached;
    try {
      const detail = await client.session.form.get({ sessionID: sessionId, formID: formId });
      return Array.isArray(detail.fields) ? detail.fields : null;
    } catch {
      return null;
    }
  };

  const replyQuestion = async (
    sessionId: string,
    formId: string,
    answers: string[][],
    directory?: string,
  ): Promise<OpenCodeHttpResult> => {
    try {
      const client = getClient(directory);
      const fields = await resolveFormFields(client, sessionId, formId);
      if (!fields || fields.length === 0) {
        return { ok: false, status: 0, error: 'form_not_found', data: null };
      }
      const answer: Record<string, FormValue> = {};
      fields.forEach((field, index) => {
        answer[field.key] = fieldAnswer(field, answers[index] ?? []);
      });
      await client.session.form.reply({
        sessionID: sessionId,
        formID: formId,
        answer,
      }, { signal: withTimeout(PROMPT_TIMEOUT_MS) });
      return okResult(null, 204);
    } catch (error) {
      return failure(error, 'reply_question_failed');
    }
  };

  const rejectQuestion = async (
    sessionId: string,
    formId: string,
    directory?: string,
  ): Promise<OpenCodeHttpResult> => {
    try {
      await getClient(directory).session.form.cancel({
        sessionID: sessionId,
        formID: formId,
      }, { signal: withTimeout(PROMPT_TIMEOUT_MS) });
      return okResult(null, 204);
    } catch (error) {
      return failure(error, 'reject_question_failed');
    }
  };

  const listModels = async (): Promise<string[]> => {
    try {
      const response = await getClient().model.list();
      const models = Array.isArray(response.data) ? response.data : [];
      const names: string[] = [];
      for (const model of models) {
        if (typeof model.providerID === 'string' && model.providerID
          && typeof model.modelID === 'string' && model.modelID) {
          names.push(`${model.providerID}/${model.modelID}`);
        }
      }
      return Array.from(new Set(names)).sort();
    } catch {
      return [];
    }
  };

  return {
    isHealthy,
    listProjects,
    listSessionsGlobal,
    listSessionsGlobalOrThrow,
    listSessionsForDirectory,
    sessionStatus,
    getSession,
    createSession,
    promptAsync,
    summarize,
    abortSession,
    listMessages,
    listPermissions,
    replyPermission,
    listQuestions,
    replyQuestion,
    rejectQuestion,
    listModels,
    restoreSessionModel,
  };
};

export type OpenCodeHttpClient = ReturnType<typeof createOpencodeHttpClient>;
