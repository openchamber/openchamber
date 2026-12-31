import { binding } from '../../native.js';
import type { createNodeStatusPublisher as create } from '../../../contracts/lib/node-self/status-publisher.js';

export const NODE_STATUS_EVENT = 'openchamber:node.status';
export const STATUS_PUBLISH_INTERVAL_MS = 2_000;
type Options = Parameters<typeof create>[0];
type Receive = (status: Awaited<ReturnType<Options['readStatus']>>) => void;
const publisher = binding<(options: Required<Pick<Options, 'publish' | 'setTimer' | 'clearTimer'>> & {
  last: number; interval: number; type: string; clock(): number; read(receive: Receive, done: () => void): void;
}) => ReturnType<typeof create>>('spaces.statusPublisher');

export const createNodeStatusPublisher: typeof create = ({
  readStatus, publish, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, logger = console,
}) => publisher({
  last: -Infinity, interval: STATUS_PUBLISH_INTERVAL_MS, type: NODE_STATUS_EVENT,
  clock: now, publish, setTimer, clearTimer,
  read(receive, done) {
    const dispatch = async () => { receive(await readStatus()); };
    void dispatch().catch(error => {
      logger.warn?.(`[node-self] the status could not be published: ${error instanceof Error ? error.message : 'error'}`);
    }).finally(done);
  },
});
