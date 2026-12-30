import { OpencodeApiError, opencodeClient } from '@/lib/opencode/client';
import type { PermissionReply, SessionStatus } from '@/lib/opencode/model';
import { ascendingId } from '@/lib/opencode/ids';
import { enableHarnessIntegration, isHarnessProviderId, isHarnessSessionId } from './adapt';
import {
  cancelHarnessFormForOpenCode,
  configureHarnessModelForOpenCode,
  createHarnessSessionForOpenCode,
  deleteHarnessSessionForOpenCode,
  getHarnessActiveStatusesForOpenCode,
  getHarnessMessagesForOpenCode,
  getHarnessSessionForOpenCode,
  getHarnessSessionMessageForOpenCode,
  interruptHarnessForOpenCode,
  listHarnessSessionsForOpenCode,
  listPendingHarnessFormsForOpenCode,
  listPendingHarnessPermissionsForOpenCode,
  renameHarnessSessionForOpenCode,
  replyHarnessFormForOpenCode,
  replyHarnessPermissionForOpenCode,
  sendHarnessPromptForOpenCode,
} from './opencode-facade';

let installed = false;

const mergeUniqueById = <Item extends { id: string }>(first: readonly Item[], second: readonly Item[]): Item[] => {
  const byId = new Map<string, Item>();
  for (const item of first) byId.set(item.id, item);
  for (const item of second) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  return [...byId.values()];
};

const installHarnessOpenCodeClientHooks = (): void => {
  if (installed) return;
  installed = true;

  const originalListSessionsPage = opencodeClient.listSessionsPage.bind(opencodeClient);
  const originalCreateSession = opencodeClient.createSession.bind(opencodeClient);
  const originalGetSession = opencodeClient.getSession.bind(opencodeClient);
  const originalGetSessionUnscoped = opencodeClient.getSessionUnscoped.bind(opencodeClient);
  const originalDeleteSession = opencodeClient.deleteSession.bind(opencodeClient);
  const originalRenameSession = opencodeClient.renameSession.bind(opencodeClient);
  const originalSetSessionPermissions = opencodeClient.setSessionPermissions.bind(opencodeClient);
  const originalViewSession = opencodeClient.viewSession.bind(opencodeClient);
  const originalMoveSession = opencodeClient.moveSession.bind(opencodeClient);
  const originalSwitchSessionModel = opencodeClient.switchSessionModel.bind(opencodeClient);
  const originalSwitchSessionAgent = opencodeClient.switchSessionAgent.bind(opencodeClient);
  const originalGetSessionMessages = opencodeClient.getSessionMessages.bind(opencodeClient);
  const originalGetSessionInbox = opencodeClient.getSessionInbox.bind(opencodeClient);
  const originalGetSessionMessage = opencodeClient.getSessionMessage.bind(opencodeClient);
  const originalGetToolContentMessage = opencodeClient.getToolContentMessage.bind(opencodeClient);
  const originalApplySendSelection = opencodeClient.applySendSelection.bind(opencodeClient);
  const originalSendMessage = opencodeClient.sendMessage.bind(opencodeClient);
  const originalSendCommand = opencodeClient.sendCommand.bind(opencodeClient);
  const originalAbortSession = opencodeClient.abortSession.bind(opencodeClient);
  const originalBackgroundSessionWork = opencodeClient.backgroundSessionWork.bind(opencodeClient);
  const originalGetActiveSessionStatuses = opencodeClient.getActiveSessionStatuses.bind(opencodeClient);
  const originalReplyToPermission = opencodeClient.replyToPermission.bind(opencodeClient);
  const originalListPendingPermissions = opencodeClient.listPendingPermissions.bind(opencodeClient);
  const originalReplyToForm = opencodeClient.replyToForm.bind(opencodeClient);
  const originalCancelForm = opencodeClient.cancelForm.bind(opencodeClient);
  const originalListPendingForms = opencodeClient.listPendingForms.bind(opencodeClient);

  opencodeClient.listSessionsPage = async (options = {}) => {
    const page = await originalListSessionsPage(options);
    if (options.cursor || options.machineId) return page;
    const directory = options.global ? null : (options.directory ?? opencodeClient.getDirectory() ?? null);
    const harness = await listHarnessSessionsForOpenCode({ directory, global: options.global === true });
    if (harness.length === 0) return page;
    const sessions = [...page.sessions, ...harness].sort((left, right) => (right.time.updated ?? 0) - (left.time.updated ?? 0));
    return { ...page, sessions };
  };

  opencodeClient.createSession = async (params, directory) => {
    if (params?.model && isHarnessProviderId(params.model.providerID)) {
      const requestDirectory = directory ?? opencodeClient.getDirectory();
      if (!requestDirectory) throw new Error('A directory is required to create a harness session');
      const created = await createHarnessSessionForOpenCode({
        id: params.id,
        title: params.title,
        directory: requestDirectory,
        model: { providerID: params.model.providerID, id: params.model.id, variant: params.model.variant ?? null },
      });
      if (!created) throw new Error('Could not create harness session');
      return created;
    }
    return originalCreateSession(params, directory);
  };

  opencodeClient.getSession = async (id, directory, signal) => (
    isHarnessSessionId(id) ? getHarnessSessionForOpenCode(id) : originalGetSession(id, directory, signal)
  );

  opencodeClient.getSessionUnscoped = async (id) => (
    isHarnessSessionId(id) ? getHarnessSessionForOpenCode(id) : originalGetSessionUnscoped(id)
  );

  opencodeClient.deleteSession = async (id, directory) => {
    if (isHarnessSessionId(id)) {
      await deleteHarnessSessionForOpenCode(id);
      return true;
    }
    return originalDeleteSession(id, directory);
  };

  opencodeClient.renameSession = async (id, title, directory) => {
    if (isHarnessSessionId(id)) {
      await renameHarnessSessionForOpenCode(id, title);
      return;
    }
    return originalRenameSession(id, title, directory);
  };

  opencodeClient.setSessionPermissions = async (id, permissions, directory) => {
    if (isHarnessSessionId(id)) return;
    return originalSetSessionPermissions(id, permissions, directory);
  };

  opencodeClient.viewSession = async (id, idle, directory) => {
    if (isHarnessSessionId(id)) return;
    return originalViewSession(id, idle, directory);
  };

  opencodeClient.moveSession = async (id, toDirectory, options) => {
    if (isHarnessSessionId(id)) return;
    return originalMoveSession(id, toDirectory, options);
  };

  opencodeClient.switchSessionModel = async (id, model, directory) => {
    if (isHarnessSessionId(id)) {
      await configureHarnessModelForOpenCode(id, { providerID: model.providerID, id: model.id, variant: model.variant ?? null });
      return;
    }
    return originalSwitchSessionModel(id, model, directory);
  };

  opencodeClient.switchSessionAgent = async (id, agent, directory) => {
    if (isHarnessSessionId(id)) return;
    return originalSwitchSessionAgent(id, agent, directory);
  };

  opencodeClient.getSessionMessages = async (id, options, directory) => (
    isHarnessSessionId(id) ? getHarnessMessagesForOpenCode(id, options) : originalGetSessionMessages(id, options, directory)
  );

  opencodeClient.getSessionInbox = async (id, directory, signal) => (
    isHarnessSessionId(id) ? [] : originalGetSessionInbox(id, directory, signal)
  );

  opencodeClient.getSessionMessage = async (id, messageID, directory, signal) => {
    if (isHarnessSessionId(id)) {
      const found = await getHarnessSessionMessageForOpenCode(id, messageID);
      if (!found) throw new OpencodeApiError('session.message.get', 'Message not found', { status: 404, tag: 'MessageNotFoundError' });
      return found;
    }
    return originalGetSessionMessage(id, messageID, directory, signal);
  };

  opencodeClient.getToolContentMessage = async (id, messageID, directory) => {
    if (isHarnessSessionId(id)) {
      const found = await getHarnessSessionMessageForOpenCode(id, messageID);
      if (!found) throw new OpencodeApiError('session.message.get', 'Message not found', { status: 404, tag: 'MessageNotFoundError' });
      return found;
    }
    return originalGetToolContentMessage(id, messageID, directory);
  };

  opencodeClient.applySendSelection = async (sessionID, selection, directory, runtime) => {
    if (isHarnessSessionId(sessionID)) {
      void directory;
      void runtime;
      if (selection.model && isHarnessProviderId(selection.model.providerID)) {
        await configureHarnessModelForOpenCode(sessionID, {
          providerID: selection.model.providerID,
          id: selection.model.id,
          variant: selection.model.variant ?? null,
        });
      }
      return;
    }
    return originalApplySendSelection(sessionID, selection, directory, runtime);
  };

  opencodeClient.sendMessage = async (params) => {
    if (isHarnessProviderId(params.providerID) && !isHarnessSessionId(params.id)) {
      throw new Error('Harness models are only available in new sessions');
    }
    if (!isHarnessSessionId(params.id) && !isHarnessProviderId(params.providerID)) {
      return originalSendMessage(params);
    }
    const selection = params.resolveSelection ? await params.resolveSelection() : { model: params.model, agent: params.agent };
    if (selection.model && !isHarnessProviderId(selection.model.providerID)) {
      throw new Error('This session uses a harness and cannot switch to another model provider');
    }
    const messageId = params.messageId ?? ascendingId("msg");
    await params.beforeSend?.();
    const input: Parameters<typeof sendHarnessPromptForOpenCode>[0] = {
      sessionId: params.id,
      text: params.text,
      files: params.files ?? [],
      messageId,
    };
    if (params.delivery) input.delivery = params.delivery;
    if (selection.model && isHarnessProviderId(selection.model.providerID)) {
      input.model = { providerID: selection.model.providerID, id: selection.model.id, variant: selection.model.variant ?? null };
    }
    await sendHarnessPromptForOpenCode(input);
    return messageId;
  };

  opencodeClient.sendCommand = async (params) => {
    if (!isHarnessSessionId(params.id)) return originalSendCommand(params);
    const selection = params.resolveSelection ? await params.resolveSelection() : { model: params.model, agent: params.agent };
    const input: Parameters<typeof sendHarnessPromptForOpenCode>[0] = {
      sessionId: params.id,
      text: [params.command, params.arguments].filter(Boolean).join(' '),
      files: params.files ?? [],
      messageId: ascendingId("msg"),
    };
    if (params.delivery) input.delivery = params.delivery;
    if (selection.model && isHarnessProviderId(selection.model.providerID)) {
      input.model = { providerID: selection.model.providerID, id: selection.model.id, variant: selection.model.variant ?? null };
    }
    await sendHarnessPromptForOpenCode(input);
  };

  opencodeClient.abortSession = async (id, directory, options) => {
    if (isHarnessSessionId(id)) {
      await interruptHarnessForOpenCode(id);
      return true;
    }
    return originalAbortSession(id, directory, options);
  };

  opencodeClient.backgroundSessionWork = async (id, directory) => {
    if (isHarnessSessionId(id)) return;
    return originalBackgroundSessionWork(id, directory);
  };

  opencodeClient.getActiveSessionStatuses = async (directory) => {
    const statuses = await originalGetActiveSessionStatuses(directory);
    const harness = await getHarnessActiveStatusesForOpenCode(directory);
    const entries = Object.entries(harness);
    if (entries.length === 0) return statuses;
    const merged: Record<string, SessionStatus> = statuses ? { ...statuses } : {};
    for (const [sessionID, status] of entries) {
      if (!merged[sessionID]) merged[sessionID] = status;
    }
    return merged;
  };

  opencodeClient.replyToPermission = async (sessionID, requestID, reply: PermissionReply, options) => {
    if (isHarnessSessionId(sessionID)) {
      await replyHarnessPermissionForOpenCode(sessionID, requestID, reply, options?.message);
      return true;
    }
    return originalReplyToPermission(sessionID, requestID, reply, options);
  };

  opencodeClient.listPendingPermissions = async (options) => {
    const directories = options?.directories?.flatMap((directory) => directory ? [directory] : []);
    const [existing, harness] = await Promise.all([
      originalListPendingPermissions(options),
      listPendingHarnessPermissionsForOpenCode(directories),
    ]);
    return mergeUniqueById(existing, harness);
  };

  opencodeClient.replyToForm = async (sessionID, formID, answer, directory) => {
    if (isHarnessSessionId(sessionID)) {
      await replyHarnessFormForOpenCode(sessionID, formID, answer);
      return true;
    }
    return originalReplyToForm(sessionID, formID, answer, directory);
  };

  opencodeClient.cancelForm = async (sessionID, formID, directory, message) => {
    if (isHarnessSessionId(sessionID)) {
      await cancelHarnessFormForOpenCode(sessionID, formID, message);
      return true;
    }
    return originalCancelForm(sessionID, formID, directory, message);
  };

  opencodeClient.listPendingForms = async (options) => {
    const directories = options?.directories?.flatMap((directory) => directory ? [directory] : []);
    const [existing, harness] = await Promise.all([
      originalListPendingForms(options),
      listPendingHarnessFormsForOpenCode(directories),
    ]);
    return mergeUniqueById(existing, harness);
  };
};

export const setupHarnessIntegration = (): void => {
  enableHarnessIntegration();
  installHarnessOpenCodeClientHooks();
};
