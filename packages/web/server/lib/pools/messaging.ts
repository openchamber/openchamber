import { z } from 'zod';
import type { messageInput, Item, Pool } from './contracts.js';
import { dependenciesFor, enqueue, resourcesFor } from './queue.js';
import { workerFor } from './workers.js';

type Message = Pool['messages'][number];
export const pageInput = z.strictObject({
  after: z.number().int().nonnegative().default(0),
  limit: z.number().int().min(1).max(50).default(20),
});

export function publicMessage({ id, at, from, to, text, recipients }: Message) {
  return { id, at, from, to, text, recipients };
}

export function messagePage(pool: Pick<Pool, 'messages'>, { after, limit }: z.infer<typeof pageInput>) {
  const messages = pool.messages.slice(after, after + limit).map(publicMessage);
  return { messages, after: messages.at(-1)?.id ?? after, hasMore: after + messages.length < pool.messages.length };
}

function nameOf(pool: Pool, task: Item) {
  if (task.attempt) return task.attempt.worker;
  if (task.state === 'done') return task.history?.at(-1)?.worker;
  const profile = pool.roles.find(role => role.name === task.role);
  return profile && workerFor(task, profile);
}

function matches(pool: Pool, to: Message['to'], task: Item, sender?: Item) {
  if ('task' in to) return task.key === to.task;
  if ('tasks' in to) return to.tasks.includes(task.key);
  if ('agent' in to) return nameOf(pool, task) === to.agent;
  if ('role' in to) return task.role === to.role;
  if (to.group !== 'related') return resourcesFor(task).includes(to.group);
  return sender && (dependenciesFor(pool, sender).includes(task.key) || dependenciesFor(pool, task).includes(sender.key) ||
    resourcesFor(task).some(resource => resourcesFor(sender).includes(resource)));
}

function destination(pool: Pool, task: Item, id: number, depth: number) {
  const worker = nameOf(pool, task);
  const active = worker && pool.tasks.find(t => !t.replyTo && t.attempt?.worker === worker && !t.attempt.report && !t.attempt.delivered);
  if (active) return active.key;
  if (task.state === 'running' || task.state === 'queued') return task.key;
  if (task.state !== 'done' || task.replyTo || depth) return;
  const available = pool.tasks.find(t => t.replyTo === task.key && t.replyAttempt === task.attempts &&
    (t.state === 'queued' || (t.state === 'running' && !t.attempt?.delivered && !t.attempt?.report)));
  if (available) return available.key;
  if (!pool.roles.some(role => role.name === task.role) || pool.tasks.length >= 200) return;
  let index = pool.tasks.length;
  while (pool.tasks.some(t => t.key === `message.${id}.${index}`)) index++;
  const key = `message.${id}.${index}`;
  enqueue(pool, [{
    key, worker: worker ?? 'fresh', role: task.role, resources: [], dependsOn: [],
    brief: `Answer from the saved report for ${task.key}, attempt ${task.attempts}. This is a separate read-only session. You have no memory of the author's session. Cite the source, state what the evidence cannot establish, and do not change files or start work. If an active teammate needs an answer, send one direct reply. Return the answer and its evidence in your report.`,
  }], task.key);
  const followUp = pool.tasks.at(-1);
  if (followUp) {
    followUp.messageDepth = depth + 1;
    followUp.replyTo = task.key;
    followUp.replyAttempt = task.attempts || undefined;
  }
  return key;
}

export function readdressPending(pool: Pool, item: Item) {
  if (pool.state !== 'running' && pool.state !== 'paused') return;
  for (const message of pool.messages) {
    if (!message.pending.includes(item.key)) continue;
    const next = destination(pool, item, message.id, message.wakeDepth ?? 0);
    message.pending = message.pending.filter(key => key !== item.key);
    if (next && !message.pending.includes(next)) message.pending.push(next);
  }
}

export function sendMessage(pool: Pool, { to, text }: z.infer<typeof messageInput>, sender?: Item) {
  if ('tasks' in to) {
    to.tasks = [...new Set(to.tasks)].sort();
    const unknown = to.tasks.find(key => !pool.tasks.some(t => t.key === key && t.state !== 'cancelled'));
    if (unknown) throw new Error(`Unknown or cancelled task: ${unknown}`);
  }
  const name = sender && nameOf(pool, sender);
  const from = sender?.replyTo ?? name ?? sender?.key ?? 'owner';
  const duplicate = pool.messages.find(m => m.senderTask === sender?.key && m.senderAttempt === sender?.attempts &&
    m.text === text && JSON.stringify(m.to) === JSON.stringify(to));
  if (duplicate) return publicMessage(duplicate);
  if (sender?.replyTo && !('task' in to || 'agent' in to)) throw new Error('Send a direct reply to an active teammate');
  if (pool.messages.length >= 1000) throw new Error('This squad has reached its message limit');
  const id = pool.messages.length + 1;
  const wakeDepth = sender?.messageDepth ?? 0;
  const recipients = new Map<string, string>();
  const addressed: NonNullable<Message['addressed']> = [];
  const candidates = pool.tasks.filter(t => t !== sender && t.key !== sender?.replyTo && !t.replyTo &&
    t.state !== 'cancelled' && matches(pool, to, t, sender));
  if ('agent' in to) candidates.sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
  for (const task of candidates) {
    if (sender?.replyTo && (!task.attempt || task.attempt.report || task.attempt.delivered)) continue;
    const worker = nameOf(pool, task);
    if (worker && worker === name) continue;
    const recipient = 'tasks' in to ? task.key : worker ?? task.key;
    if (recipients.has(recipient)) continue;
    const target = destination(pool, task, id, wakeDepth);
    if (target) {
      recipients.set(recipient, target);
      const assigned = pool.tasks.find(t => t.key === target);
      const source = assigned?.replyTo ? task : assigned ?? task;
      addressed.push({ key: source.key, attempt: source.attempts + Number(source.state === 'queued') });
    }
  }
  if (!recipients.size) throw new Error('No other worker can receive this squad message');
  if ('tasks' in to && to.tasks.some(key => key !== sender?.key && !recipients.has(key))) {
    throw new Error('Some requested tasks cannot receive this message. Check squad.status and choose the recipients again.');
  }
  const message = { id, at: Date.now(), from, to, text, recipients: [...recipients.keys()],
    senderTask: sender?.key, senderAttempt: sender?.attempts, addressed, wakeDepth, pending: [...new Set(recipients.values())] };
  pool.messages.push(message);
  return publicMessage(message);
}

export function messagePrompt(pool: Pool, item: Item) {
  const incoming = pool.messages.filter(message => message.pending.includes(item.key));
  const source = item.replyTo && pool.tasks.find(t => t.key === item.replyTo);
  const agreements = source ? pool.messages.filter(m => !incoming.includes(m) && (
    (m.senderTask === source.key && m.senderAttempt === item.replyAttempt) ||
    m.addressed?.some(address => address.key === source.key && address.attempt === item.replyAttempt) ||
    (!m.addressed && 'task' in m.to && m.to.task === source.key)
  )) : [];
  for (const message of incoming) message.pending = message.pending.filter(key => key !== item.key);
  return [
    'Use squad.status for progress. Read full criteria and evidence with squad.result and squad:{key,attempt?}. For pages pass after and limit, continuing while hasMore. Use this squadId. Never read other sessions.',
    'For a concrete request or decision use squad.message with squad:{to:{task:"key"},text:"..."}. For parallel tasks use to:{tasks:["pin","pill"]}. Other addresses: agent name, role, group:"related" for dependencies or shared resources, or group:"resource-name". Never echo, acknowledge or forward automatically. Read agreements with squad.messages. Facts belong in squad.knowledge.',
    ...(agreements.length ? [`Saved agreements for ${item.replyTo} (${agreements.length}, last 4 shown): ${JSON.stringify(agreements.slice(-4).map(publicMessage))}`] : []),
    ...(incoming.length ? [`Incoming messages (${incoming.length}, read earlier ones with squad.messages): ${JSON.stringify(incoming.slice(-4).map(publicMessage))}`] : []),
  ].join('\n');
}

export function hasMessages(pool: Pool) {
  if (pool.state !== 'running' && pool.state !== 'paused') return false;
  return pool.tasks.some(({ attempt, key }) => attempt?.admitted && !attempt.delivered && !attempt.report &&
    ((attempt.knowledgeAfter ?? 0) < (pool.knowledgeNewest ?? 0) || pool.messages.some(m => m.pending.includes(key))));
}
