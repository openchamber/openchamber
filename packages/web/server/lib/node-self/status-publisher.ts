import type { NodeStatus } from './status.js';

export const NODE_STATUS_EVENT = 'openchamber:node.status';
export const STATUS_PUBLISH_INTERVAL_MS = 2_000;

const changeOf = (status: NodeStatus) => JSON.stringify([status.resources, status.running, status.slots, status.satellite, status.agentsOff, status.icon]);

export function createNodeStatusPublisher({ readStatus, publish, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, logger = console }: {
  readStatus: () => Promise<NodeStatus>;
  publish: (event: { type: typeof NODE_STATUS_EVENT; properties: NodeStatus }) => void;
  now?: () => number;
  setTimer?: (callback: () => void, milliseconds: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
  logger?: { warn?: (message: string) => void };
}) {
  let last: string | null = null;
  let publishedAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let reading: Promise<void> | null = null;
  let again = false;
  let closed = false;

  const readAndPublish = async () => {
    const status = await readStatus();
    const change = changeOf(status);
    if (change === last || closed) return;
    last = change;
    publishedAt = now();
    publish({ type: NODE_STATUS_EVENT, properties: status });
  };

  const run = () => {
    if (reading) {
      again = true;
      return;
    }
    reading = readAndPublish()
      .catch((error) => logger.warn?.(`[node-self] the status could not be published: ${error instanceof Error ? error.message : 'error'}`))
      .finally(() => {
        reading = null;
        if (again) {
          again = false;
          notify();
        }
      });
  };

  const notify = () => {
    if (closed || timer !== null) return;
    const wait = Math.max(0, publishedAt + STATUS_PUBLISH_INTERVAL_MS - now());
    if (wait === 0) {
      run();
      return;
    }
    timer = setTimer(() => {
      timer = null;
      run();
    }, wait);
    timer.unref?.();
  };

  return {
    notify,
    close() {
      closed = true;
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
  };
}
