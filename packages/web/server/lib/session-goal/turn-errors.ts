import type { AssistantInfo, LoopMessage } from './runtime.js';

const isCallable = (value: unknown): value is CallableFunction => value instanceof Function;
const hasTrim = (value: unknown): value is { trim?: unknown } => value != null;
const positiveNumber = (value: unknown): value is number => Number.isFinite(value) && Number(value) > 0;

export const getErrorName = (error: AssistantInfo['error']) => {
  const name = error?.name;
  const trim = hasTrim(name) ? name.trim : undefined;
  if (trim == null) return '';
  if (!isCallable(trim)) throw new TypeError('error?.name?.trim is not a function');
  const trimmed: unknown = Function.prototype.call.call(trim, name);
  return trimmed ?? '';
};

export const isLengthTruncated = (info: AssistantInfo | undefined, { errorName = getErrorName(info?.error) }: { errorName?: unknown } = {}) => {
  const error = info?.error;
  const hasError = error !== null && error !== undefined;
  return errorName === 'MessageOutputLengthError' || (!hasError && info?.finish === 'length');
};

export const hasRepeatedLengthTail = (messages: LoopMessage[], latestAssistant: LoopMessage | null, goalCreatedAt: number) => {
  const latestInfo = latestAssistant?.info;
  if (!latestAssistant || latestInfo?.role !== 'assistant' || latestInfo.summary === true) return false;
  const latestIndex = messages.indexOf(latestAssistant);
  const latestCreated = latestInfo?.time?.created;
  if (
    latestIndex < 0
    || !(Number(latestInfo.time.completed) > 0)
    || !positiveNumber(latestCreated)
    || !isLengthTruncated(latestInfo)
  ) return false;

  let previous = null;
  for (let i = 0; i < messages.length; i += 1) {
    const info = messages[i]?.info;
    if (info?.role !== 'assistant' || info.summary === true || !(Number(info.time.completed) > 0)) continue;
    const created = info.time?.created;
    if (!positiveNumber(created)) continue;
    if (i === latestIndex) continue;
    if (created > latestCreated || (created === latestCreated && i > latestIndex)) continue;
    if (
      !previous
      || created > previous.created
      || (created === previous.created && i > previous.index)
    ) {
      previous = { info, created, index: i };
    }
  }

  return Boolean(
    previous
    && previous.created > goalCreatedAt
    && isLengthTruncated(previous.info),
  );
};
