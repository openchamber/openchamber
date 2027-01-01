import type { Scene } from './twins.ts';
import { busy, both, chat, enqueue, sent } from './twins-scenes.ts';

// What one server holds when it goes away while the other one works on.
const leaves = (name: string, signal: 'SIGKILL' | 'SIGTERM', who: 0 | 1): Scene => ({
  name,
  async play(place, note) {
    const pair = await both(place);
    const [gone, stays] = who === 0 ? [pair[0], pair[1]] : [pair[1], pair[0]];
    note('ready', [await gone.ready(), await stays.ready()]);
    place.model.hold = 60_000;
    const [left, kept] = [await chat(place, gone), await chat(place, stays)];
    await busy(place, gone, left, 'start');
    await busy(place, stays, kept, 'start');
    note('queued', [(await enqueue(place, gone, left, 'left-word')).status, (await enqueue(place, stays, kept, 'kept-word')).status]);
    await Bun.sleep(1500);
    await place.stop(gone, signal);
    // The one that stays writes its own queue after the other is gone.
    note('queued later', (await enqueue(place, stays, kept, 'later-word')).status);
    place.model.hold = 0;
    await Bun.sleep(1500);
    const again = await place.start();
    note('back', [again.exit(), await again.ready(), await stays.ready()]);
    for (let i = 0; i < 300 && await sent(again, left, 'left-word') === 0; i += 1) await Bun.sleep(200);
    await place.stop(stays);
    const last = await place.start();
    note('last', [last.exit(), await last.ready()]);
    for (let i = 0; i < 300 && (await sent(last, kept, 'kept-word') === 0 || await sent(last, kept, 'later-word') === 0); i += 1) await Bun.sleep(200);
    await Bun.sleep(3000);
    note('sent', [await sent(last, left, 'left-word'), await sent(last, kept, 'kept-word'), await sent(last, kept, 'later-word')]);
  },
});

export const left: Scene[] = [
  leaves('first killed with a queue', 'SIGKILL', 0),
  leaves('second killed with a queue', 'SIGKILL', 1),
  leaves('first stops with a queue', 'SIGTERM', 0),
  leaves('second stops with a queue', 'SIGTERM', 1),
];
