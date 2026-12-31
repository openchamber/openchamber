import { z } from 'zod';
import { binding } from '../../native.js';
import { isSafetyHoldMessage } from '../../notification-sources.js';
import { isEnterpriseMode } from '../enterprise-mode.js';
import { createSessionActivityProbe } from '../opencode/session-activity.js';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import { createAssistantReplies } from './assistant-replies.js';
import { createDescendantTagClearing } from './descendant-tags.js';
import { createGoalNotifier } from './goal-notice.js';
import { isJsonObject, isString } from './inputs.js';
import { genericNotificationTitle, truncateNotificationText } from './message.js';
import { createPluginPush } from './plugin-push.js';
import { createPullRequestNotifier } from './pull-request-notice.js';
import { createPushFanout } from './push-fanout.js';
import { createPushTags, isPluginTag, keepNewest, OPEN_PUSH_TAGS_LIMIT } from './push-tags.js';
import { createWorkDoneQueue, readyNoticeDefaults } from './ready-notice.js';
import { createSessionParents } from './session-parents.js';
import { buildSessionDeepLinkUrl, buildQuestionDeepLinkUrl, workflowRunOfQuestion, resolveReplyTarget, createTargetMetadataReader } from './session-target.js';
import { notificationTexts, defaultNotificationTemplates, withTemplateDefaults } from './template-locales.js';
import { createTriggerSource } from './trigger-source.js';
import { createTurnDecisions, isPushOnly, pushesHere } from './turn-push.js';
import type { createNotificationTriggerRuntime as Factory, NotificationTriggerEvent as Event, ShareAnswerNotice, TriggerInfo } from '../../../contracts/lib/notifications/runtime.js';
import type { JsonValue, NotificationPayload } from '../../../contracts/lib/notifications/contracts.js';
import type { NotificationKind } from '../../../contracts/lib/notifications/push-fanout.js';
export type * from '../../../contracts/lib/notifications/runtime.js';

type Runtime = ReturnType<typeof Factory>;
type Deps = Parameters<typeof Factory>[0];
type Settings = Awaited<ReturnType<Deps['readSettingsFromDisk']>>;
type Notice = { kind: NotificationKind; title: string; body: string; tag: string; sessionId?: string | undefined;
  sessionName?: string | undefined; directory?: string | undefined };
type Answer = ShareAnswerNotice & { woken: boolean };
type Timer = ReturnType<typeof setTimeout>;
type Pending = { timer: Timer; cause: JsonValue };
type Template = { title: string; message: string };
const target = binding<(props: Event['properties']) => { id?: string; directory?: string }>('account.triggerTarget');
const classify = binding<(settings: Settings, kind: string | undefined, elapsed: boolean) =>
  Parameters<typeof readyNoticeDefaults>[1] | null>('account.triggerReady');
const question = binding<(props: Event['properties'], type: string, id: string, check: typeof isSafetyHoldMessage) =>
  [string | undefined, JsonValue, string, string, string, string]>('account.triggerAsk');
const clear = binding<(tags: ReturnType<typeof createPushTags>, id: string, start: boolean, plugin: typeof isPluginTag) => void>('account.triggerClear');
const channel = binding<(notice: Notice, enterprise: boolean, generic: typeof genericNotificationTitle, link: typeof buildSessionDeepLinkUrl) =>
  Parameters<NonNullable<Deps['deliverToExtensionChannels']>>[0]['notification']>('account.triggerChannel');
const share = binding<(answers: Answer[], texts: ReturnType<typeof notificationTexts>, format: (text: string, label: string, title: string) => string) =>
  [string, string, string, boolean]>('account.triggerShare');
const summary = z.object({ id: z.string().optional(), title: z.string().optional(), directory: z.string().optional(),
  location: z.object({ directory: z.string().optional() }).optional() });
const record = z.record(z.string(), z.json());
const field = (value: JsonValue | undefined, key: string) => isJsonObject(value) && !Array.isArray(value) ? value[key] : undefined;
const text = (value: JsonValue | undefined) => isString(value) ? value : '';
const localeOf = ({ locale }: Settings) => {
  if (field(locale, 'trim') != null) throw new TypeError('value?.trim is not a function');
  return isString(locale) ? locale : undefined;
};
function phoneBodyOf(prefix: string | { toString(): string } | undefined, content: string) {
  const detail = truncateNotificationText((content ?? '').trim());
  return detail && prefix ? `${prefix}: ${detail}` : detail;
}
const failure = (label: string) => <T>(error: T) => console.warn(`[Notification] ${label}:`, error instanceof Error ? error.message : error);
const active = z.object({ openchamber: z.object({ goal: z.object({ status: z.literal('active') }) }) });

export const createNotificationTriggerRuntime: typeof Factory = deps => {
  const { readSettingsFromDisk: readSettings, readSessionMetadata = null, isAnyUiVisible = () => false,
    emitDesktopNotification, broadcastUiNotification, deliverToExtensionChannels } = deps;
  const { hostSource, sourceFor } = createTriggerSource(deps);
  const hostProbe = createSessionActivityProbe({ ...hostSource, timeoutMs: 2000 });
  const pushTags = createPushTags(deps.openPushTagsStore ?? null, deps.clearApnsNotifications ?? null);
  const fanoutPush = createPushFanout({ ...deps, pushTags, readSettings });
  const cleared = new Map<string, number>();
  const cooldown = new Map<string, number>();
  const timers = new Map<string, Pending>();
  const handled = new Set<string>();
  const queue = createWorkDoneQueue();
  let generation = 0;
  let focus = deps.getIsWindowFocused;
  let batch: { answers: Answer[]; at: number; timer?: Timer } | undefined;
  const isWindowFocused = () => focus?.() === true;
  const suppressed = (settings: Settings) => settings.notificationMode !== 'always' && isWindowFocused();
  const showInOpenClients = (payload: NotificationPayload) => {
    if (!payload.requireHidden || !isAnyUiVisible()) broadcastUiNotification(payload, { desktopNotificationDelivered: emitDesktopNotification(payload) });
  };
  function sendToChannels(notice: Notice, settings: Pick<Settings, 'notificationMode'>) {
    if (!deliverToExtensionChannels) return;
    const notification = channel(notice, isEnterpriseMode(), genericNotificationTitle, buildSessionDeepLinkUrl);
    Promise.resolve(deliverToExtensionChannels({ notification, requireHidden: settings.notificationMode !== 'always' }))
      .catch(failure('extension channel delivery failed'));
  }
  async function readRecord(id: string, dir: string | undefined, space: string | null, signal = AbortSignal.timeout(2000), missing?: () => void) {
    try {
      const source = sourceFor(space);
      const base = source.buildOpenCodeUrl(`/api/session/${encodeURIComponent(id)}`, '');
      const response = await source.fetchImpl(dir && !space ? `${base}?directory=${encodeURIComponent(dir)}` : base,
        { method: 'GET', signal, headers: { Accept: 'application/json', ...source.getOpenCodeAuthHeaders() } });
      if (response.status === 404) missing?.();
      return response.ok ? record.safeParse(unwrapOpenCodeResponse(await response.json())).data ?? null : null;
    } catch { return null; }
  }
  async function readSessionSummary(id: string) {
    const data = summary.safeParse(await readRecord(id, undefined, null)).data;
    return { found: data?.id === id, name: data?.title?.trim() ?? '', directory: data?.location?.directory ?? data?.directory ?? '' };
  }
  const parents = createSessionParents(readRecord);
  const metadata = createTargetMetadataReader(readSessionMetadata, readRecord);
  const descendants = createDescendantTagClearing({ pushTags, getSpacesHost: deps.getSpacesHost ?? (() => null), readRecord });
  const clearSessionPushNotifications: Runtime['clearSessionPushNotifications'] = async (id, { turnStart = false, viewed = false } = {}) => {
    if (!id) return;
    cleared.delete(id);
    cleared.set(id, Date.now());
    keepNewest(cleared, OPEN_PUSH_TAGS_LIMIT);
    if (batch) {
      batch.answers = batch.answers.filter(answer => {
        if (answer.sessionId !== id) return true;
        if (!turnStart || answer.woken) return false;
        answer.woken = true;
        return true;
      });
      if (!batch.answers.length) { clearTimeout(batch.timer); batch = undefined; }
    }
    queue.cancel(id);
    await pushTags.restored;
    clear(pushTags, id, turnStart, isPluginTag);
    if (viewed) await descendants(id);
  };
  async function render(payload: Event, settings: Settings, session: string | undefined, space: string | null,
    key: string, defaults: Template, title: string, body: string, literal?: string) {
    let sessionName = '';
    let reply = '';
    try {
      const templates = settings.notificationTemplates;
      const entry = field(templates, key) ?? (key === 'subtask' ? field(templates, 'completion') : undefined);
      const heading = field(entry, 'title');
      const message = field(entry, 'message');
      if (field(heading, 'trim') != null || field(message, 'trim') != null) throw new TypeError('candidate?.trim is not a function');
      const template = withTemplateDefaults({ title: text(heading), message: text(message) }, defaults);
      const source = sourceFor(space);
      const vars = await deps.buildTemplateVariables(payload, session, source, template);
      sessionName = text(vars.session_name);
      if (literal !== undefined) vars.last_message = literal;
      else if (session) {
        const last = deps.extractLastMessageText(payload) || await deps.fetchLastAssistantMessageText(session, payload.properties?.info?.id, undefined, source);
        reply = vars.last_message = await deps.prepareNotificationLastMessage({ message: last, settings });
      }
      const headingText = deps.resolveNotificationTemplate(template.title, vars);
      const bodyText = deps.resolveNotificationTemplate(template.message, vars);
      title = headingText || title;
      if (deps.shouldApplyResolvedTemplateMessage(template.message, bodyText, vars)) body = bodyText;
    } catch (error) { failure('Template resolution failed, using defaults')(error); }
    return { title, body, sessionName, reply };
  }
  const replies = createAssistantReplies((event, options) => trigger(event, options));
  const decisions = createTurnDecisions(deps.gateTurnPush ?? null, deps.subscribeRemoteTurnEnds ?? null,
    (event, spaceId) => { void trigger(event, { spaceId }); });
  function cancel(tag: string, cause: JsonValue) {
    const pending = timers.get(tag);
    if (pending && (!cause || !pending.cause || cause === pending.cause)) {
      clearTimeout(pending.timer);
      timers.delete(tag);
    }
  }
  function schedule(payload: Event, type: string, id: string, directory: string | undefined, spaceId: string | null) {
    const permission = type === 'permission.asked';
    const kind = permission ? 'permission' : 'question';
    const tag = `${kind}-${id}`;
    const [sessionId, cause, header, detail, prefix, phone] = question(payload.properties, type, id, isSafetyHoldMessage);
    const key = isString(cause) ? cause : null;
    const at = Date.now();
    const stale = () => (cleared.get(id) ?? 0) >= at || Boolean(permission && key && handled.has(key));
    if (permission && stale()) return;
    cancel(tag, null);
    const timer = setTimeout(async () => {
      timers.delete(tag);
      const claim = await pushTags.claimTag(tag, { sessionId: id, cause, spaceId });
      if (stale()) return pushTags.release(tag, claim);
      const settings = await readSettings();
      if (settings.notifyOnQuestion === false || suppressed(settings) || (sessionId && await parents.isSquadWorker(sessionId, directory, spaceId))) {
        return pushTags.release(tag, claim);
      }
      const locale = localeOf(settings);
      const texts = notificationTexts(locale);
      const title = permission ? texts.permissionTitle : /plan\s*mode/i.test(header) ? texts.planModeTitle :
        /build\s*agent/i.test(header) ? texts.buildModeTitle : header || texts.questionTitle;
      const body = detail || (permission ? texts.permissionBody : texts.questionBody);
      const defaults = defaultNotificationTemplates(locale).question;
      const notice = await render(payload, settings, sessionId, spaceId, 'question', permission ? { ...defaults, title } : defaults,
        title, body, permission ? body : phone);
      if (!pushTags.isCurrent(tag, claim)) { if (permission && key) handled.add(key); return; }
      if (settings.nativeNotificationsEnabled) {
        const item: NotificationPayload = { kind, title: notice.title, body: notice.body,
          tag: permission && key ? `permission-${key}` : tag, sessionId, directory, requireHidden: settings.notificationMode !== 'always' };
        if (!permission) item.workflowRunId = workflowRunOfQuestion(sessionId, key);
        showInOpenClients(item);
      }
      if (permission && key) handled.add(key);
      const url = permission ? buildSessionDeepLinkUrl(sessionId) : buildQuestionDeepLinkUrl(sessionId, key, directory);
      void fanoutPush({ title: notice.title, body: notice.body, phoneBody: phoneBodyOf(prefix, phone), claim, tag,
        data: { url, sessionId, sessionName: notice.sessionName, type: kind } }, { requireNoSse: true });
      sendToChannels({ ...notice, kind, sessionId, tag, directory }, settings);
    }, 500);
    timers.set(tag, { timer, cause });
  }
  async function activeGoal(id: string, space: string | null) {
    try {
      const data = space ? (await readRecord(id, undefined, space))?.metadata : await readSessionMetadata?.(id);
      return active.safeParse(data).success;
    } catch { return false; }
  }
  const trigger: Runtime['maybeSendPushForTrigger'] = async (payload,
    { spaceId = null, verdict, workDoneElapsed = false, generation: connection = generation } = {}) => {
    if (!isJsonObject(payload)) return;
    const { type, properties: props } = payload;
    const { id, directory } = target(props);
    if (id) parents.observe(payload, id, directory, spaceId);
    if (type === 'message.updated' && props?.turnEnded !== true) replies.rememberAssistantStep(props?.info);
    if (!id) return;
    if (type === 'session.deleted') {
      replies.forgetPublication(id);
      return clearSessionPushNotifications(id);
    }
    if (type === 'session.status' && props?.status?.type === 'busy' && Number.isFinite(props.turnStartedAt)) {
      replies.forget(id);
      return clearSessionPushNotifications(id, { turnStart: true });
    }
    const settled = type === 'form.settled' ? props?.formID : type === 'openchamber:page-settled' ? props?.pageID : undefined;
    if (settled !== undefined) {
      cancel(`question-${id}`, settled || null);
      await pushTags.clearTag(`question-${id}`, settled || null);
      return;
    }
    if (type === 'permission.replied') {
      const request = props?.requestID ?? props?.requestId ?? props?.id;
      const key = request ? `${id}:${request}` : null;
      if (key) handled.add(key);
      await pushTags.clearTag(`permission-${id}`, key);
      return cancel(`permission-${id}`, key);
    }
    if (type === 'permission.asked' || type === 'form.created' || type === 'openchamber:page-waiting') {
      return schedule(payload, type, id, directory, spaceId);
    }
    const only = isPushOnly(payload);
    if (type === 'session.idle' || type === 'session.error') {
      if (type === 'session.idle' && props?.aborted === true) { replies.forget(id); return; }
      const turnEndedAt = Date.now();
      const reply = replies.take(id);
      if (!only && type === 'session.idle') {
        const probe = spaceId ? createSessionActivityProbe({ ...sourceFor(spaceId), timeoutMs: 2000 }) : hostProbe;
        if ((await probe.fetchRunningBackgroundJobs(id))?.some(job => job.kind !== 'shell')) return;
        const status = await probe.fetchActiveSessionStatuses();
        if (status && await probe.hasWorkingChildren(id, status)) return;
      }
      const message = text(field(props?.error, 'message')) || text(props?.error) || reply.text;
      const info: TriggerInfo = { id: decisions.start(payload, id, spaceId, turnEndedAt, () => reply.id), sessionID: id, role: 'assistant',
        finish: type === 'session.error' ? 'error' : 'stop' };
      if (message !== undefined) info.parts = [{ type: 'text', text: message }];
      return trigger({ ...payload, type: 'message.updated', properties: { ...props, turnEnded: true, turnEndedAt, info } },
        { spaceId, verdict, generation: connection });
    }
    if (type !== 'message.updated' || props?.turnEnded !== true) return;
    const info = replies.withRememberedStep(props.info);
    if (info?.role !== 'assistant' || (info.finish !== 'stop' && info.finish !== 'error')) return;
    const error = info.finish === 'error';
    const kind = error ? 'error' : 'ready';
    const tag = `${kind}-${id}`;
    const event = error ? payload : { ...payload, properties: { ...props, info } };
    const settings = await readSettings();
    if (error && settings.notifyOnError === false) return;
    if (await parents.isSquadWorker(id, directory, spaceId)) return;
    const parent = () => parents.parentIdOf(id, directory, spaceId);
    if (error) {
      if (settings.notifyOnSubagentErrors !== true && await parent()) return;
    } else {
      if (settings.notifyOnSubtasks === false && (parents.parentIdFromEvent(event) || await parent()) !== null) return;
      if (await activeGoal(id, spaceId) || (!spaceId && deps.isInAutoReview?.(id, props.turnEndedAt ?? Date.now()))) return;
    }
    const result = !error && verdict ? await verdict : null;
    const disconnected = () => !error && verdict && connection !== generation;
    if (disconnected()) return;
    const active = result?.isCurrent() && info.id === result.messageId ? result : null;
    const ended = props.turnEndedAt ?? Date.now();
    const scenario = error ? 'error' : classify(settings, active?.kind, workDoneElapsed);
    if (!scenario || (!error && (cleared.get(id) ?? 0) >= ended)) return;
    if (scenario === 'workDone' && !workDoneElapsed) {
      queue.schedule(id, ended, () => {
        void trigger(event, { spaceId, verdict, workDoneElapsed: true, generation: connection }).catch(failure('Work completion delivery failed'));
      });
      return;
    }
    if (!error && suppressed(settings)) return;
    const now = Date.now();
    if (!only && (error || scenario === 'completion') && now - (cooldown.get(tag) ?? 0) < 5000) return;
    if (!only) cooldown.set(tag, now);
    if (error && suppressed(settings)) return;
    const claim = pushesHere(spaceId, event) ? await pushTags.claimTag(tag, { sessionId: id, spaceId }) : undefined;
    const release = () => { if (claim) pushTags.release(tag, claim); };
    if ((cleared.get(id) ?? 0) >= (props.turnEndedAt ?? now)) return release();
    const locale = localeOf(settings);
    const texts = notificationTexts(locale);
    const initial = scenario === 'error' ? { defaults: defaultNotificationTemplates(locale), title: texts.errorTitle,
      body: texts.errorBody, scenarioTitle: undefined } : readyNoticeDefaults(locale, scenario, info);
    const key = !error && await parent() && scenario === 'completion' && settings.notifyOnSubtasks !== false ? 'subtask' : scenario;
    const { title, body, sessionName, reply } = await render(event, settings, id, spaceId, key, initial.defaults[key], initial.title, initial.body);
    const messageId = await resolveReplyTarget(info, () => metadata(id, directory, spaceId));
    if (disconnected() || (!error && scenario !== 'completion' && !active?.isCurrent())) return release();
    if (claim && !pushTags.isCurrent(tag, claim)) return;
    if (!only && settings.nativeNotificationsEnabled) showInOpenClients({ title, body, tag, kind, sessionId: id, messageId, directory,
      requireHidden: settings.notificationMode !== 'always' });
    const phoneBody = phoneBodyOf(error ? 'Error' : '', error || scenario === 'completion' ? reply : body ? `${title}: ${body}` : title);
    const push: Parameters<typeof fanoutPush>[0] = { title, body, phoneBody, claim, tag,
      data: { url: buildSessionDeepLinkUrl(id, messageId), sessionId: id, sessionName, messageId, type: kind } };
    if (!error) push.scenarioTitle = initial.scenarioTitle;
    await decisions.push(event, id, spaceId, deadlineAt => fanoutPush(push, { requireNoSse: true, deadlineAt }));
    if (!only) sendToChannels({ title, body, tag, kind, sessionId: id, sessionName, directory }, settings);
  };
  async function settle({ sessionId, directory, title, body, tag, type, scenarioTitle }: Omit<Notice, 'kind' | 'sessionId'> &
    { sessionId: string; type: NotificationKind; scenarioTitle?: string }) {
    const claim = await pushTags.claimTag(tag, { sessionId });
    const sessionName = text((await readRecord(sessionId, directory, null))?.title).trim();
    await fanoutPush({ title, body, phoneBody: phoneBodyOf(title, body) || title, scenarioTitle, claim, tag,
      data: { url: buildSessionDeepLinkUrl(sessionId), sessionId, sessionName, type } }, { requireNoSse: true });
    if (deliverToExtensionChannels) sendToChannels({ kind: type, title, body, tag, sessionId, directory, sessionName }, await readSettings());
  }
  async function announce(answers: Answer[]) {
    const settings = await readSettings();
    if (settings.notifyOnCompletion === false) return;
    const [sessionId, title, content, skip] = share(answers, notificationTexts(localeOf(settings)),
      (pattern, label, name) => pattern.replace('{label}', () => label).replace('{title}', () => name));
    const body = truncateNotificationText(content, 240);
    const tag = `share-${sessionId}`;
    const claim = await pushTags.claimTag(tag, { sessionId });
    claim.skipTurnStart = skip;
    const { name: sessionName, directory } = await readSessionSummary(sessionId);
    const requireHidden = settings.notificationMode !== 'always';
    const allowed = settings.nativeNotificationsEnabled === true && !(requireHidden && (isAnyUiVisible() || isWindowFocused()));
    const payload = { title, body, tag, kind: 'share-answer', sessionId, directory, requireHidden };
    const desktopNotificationDelivered = allowed && emitDesktopNotification(payload);
    broadcastUiNotification({ ...payload, showWhenFocused: true, toastOnly: !allowed }, { desktopNotificationDelivered });
    await fanoutPush({ title, body, phoneBody: phoneBodyOf(title, body) || title, claim, tag,
      data: { url: buildSessionDeepLinkUrl(sessionId), sessionId, sessionName, type: 'share-answer' } }, { requireNoSse: true });
    sendToChannels({ ...payload, kind: 'share-answer', sessionName }, settings);
  }
  const common = { readSettings, isWindowFocused, showInOpenClients, fanoutPush };
  return {
    notifyShareAnswer(answer) {
      batch ??= { answers: [], at: Date.now() };
      const current = batch;
      current.answers.push({ ...answer, woken: false });
      clearTimeout(current.timer);
      current.timer = setTimeout(() => {
        if (batch === current) batch = undefined;
        void announce(current.answers).catch(failure('shared page answer notification failed'));
      }, Math.max(0, Math.min(2000, current.at + 10000 - Date.now())));
      current.timer.unref?.();
    },
    recoveredPublication: replies.recoveredPublication, rememberPublication: replies.rememberPublication,
    maybeSendPushForTrigger: trigger, peekTurnReply: replies.peek,
    forgetTurnReplies() { generation++; replies.forgetAll(); queue.clear(); },
    setGetIsWindowFocused(callback) { focus = callback; },
    clearPendingPushBadge: pushTags.clearPendingBadge, clearSessionPushNotifications,
    notifyGoalSettled: createGoalNotifier({ ...common, ...parents, sendSettlePush: settle }),
    async notifyAutoReviewEnded({ sessionId, directory, status, error }) {
      const settings = await readSettings();
      if (settings.notifyOnCompletion === false || suppressed(settings)) return;
      const t = notificationTexts(localeOf(settings));
      const pair = { clean: [t.reviewCleanTitle, t.reviewCleanBody], disputed: [t.reviewDisputedTitle, t.reviewDisputedBody],
        limit: [t.reviewLimitTitle, t.reviewLimitBody], failed: [t.reviewFailedTitle, truncateNotificationText(error ?? '', 240)] }[status];
      if (!pair?.[0]) return;
      const [title, body] = pair;
      const tag = `review-${sessionId}`;
      if (settings.nativeNotificationsEnabled) showInOpenClients({ title, body, tag, kind: 'review', sessionId, directory,
        requireHidden: settings.notificationMode !== 'always' });
      await settle({ sessionId, directory, type: 'review', tag, title, body });
    },
    notifyPullRequest: createPullRequestNotifier({ ...common, sendToChannels }),
    pushPluginNotification: createPluginPush({ ...common, pushTags, readSessionSummary, phoneBodyOf, buildSessionDeepLinkUrl }),
  };
};
