import { createMessageQueueRuntime, parseQueuedItemInput, type MessageQueueOptions, type QueuedItem } from '@openchamber/web/server/lib/message-queue/runtime.js';
import { registerMessageQueueRoutes } from '@openchamber/web/server/lib/message-queue/routes.js';
import { attachmentWireName } from '@openchamber/web/server/lib/message-queue/attachments.js';
import { createEnqueueCancels } from '@openchamber/web/server/lib/message-queue/enqueue-cancels.js';
import { dispatchQueuedCompact } from '@openchamber/web/server/lib/message-queue/queued-compact.js';
import { scheduledPromptMetadata } from '@openchamber/web/server/lib/message-queue/scheduled-provenance.js';
import { createScheduledSends } from '@openchamber/web/server/lib/message-queue/scheduled-sends.js';
import { parseSendConfig } from '@openchamber/web/server/lib/message-queue/send-config.js';
import { createSendFailures } from '@openchamber/web/server/lib/message-queue/send-failures.js';
import { createQueuedSkills } from '@openchamber/web/server/lib/message-queue/skills.js';
import { resolveQueuedSlashCommand } from '@openchamber/web/server/lib/message-queue/slash-command.js';
import { createExistingSessionTasks, type ExistingSessionDependencies } from '@openchamber/web/server/lib/scheduled-tasks/existing-session.js';
import { registerScheduledTaskRoutes } from '@openchamber/web/server/lib/scheduled-tasks/routes.js';
import { createScheduledTaskService, type ScheduledTaskServiceDependencies } from '@openchamber/web/server/lib/scheduled-tasks/service.js';
import { resolveSessionDefaults } from '@openchamber/web/server/lib/scheduled-tasks/session-defaults.js';
import { createSessionRunWait } from '@openchamber/web/server/lib/scheduled-tasks/session-run-wait.js';
import { createScheduledTasksRuntime, type ScheduledTasksDependencies } from '@openchamber/web/server/lib/scheduled-tasks/runtime.js';

declare const scheduler: ScheduledTasksDependencies;
declare const service: ScheduledTaskServiceDependencies;
declare const existing: ExistingSessionDependencies;
declare const options: MessageQueueOptions;
declare const item: QueuedItem;
const sessions = createExistingSessionTasks(existing);
const tasks = createScheduledTasksRuntime(scheduler);
const queue = createMessageQueueRuntime({ ...options, beforeScheduledTaskSend: tasks.beforeScheduledTaskSend,
  validateScheduledTaskTarget: sessions.validateTarget, onScheduledTaskResult: tasks.onScheduledTaskResult });
const project: string = await createScheduledTaskService(service).projectOfTask('id');
const removed: QueuedItem | null = createEnqueueCancels().cancel('session', 'clientKey', [item], undefined);
const names: string[] = item.attachments.map(attachmentWireName);
const retry: number | null = createSendFailures({ now: Date.now }).record('session', item, 'failure', true);
const input = parseQueuedItemInput({ content: 'message', sendConfig: parseSendConfig(resolveSessionDefaults({})) });
const queued = await queue.enqueue('session', '/dir', input);
if (queued.itemId) await queue.take('session', queued.itemId);
if (item.scheduledTask) scheduledPromptMetadata(item.scheduledTask);
createScheduledSends(sessions.beforeSend, true).assertNotCancelled(item);
export { project, removed, names, retry, registerMessageQueueRoutes, registerScheduledTaskRoutes, dispatchQueuedCompact,
  createQueuedSkills, resolveQueuedSlashCommand, createSessionRunWait };
