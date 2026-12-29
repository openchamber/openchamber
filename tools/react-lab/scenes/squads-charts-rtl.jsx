import scene from './squads-rtl';
import { back, openSquad, squadView } from './squads';
import { squads } from './squadFixtures';

const example = squads.find(item => item.pool.poolId === 'pool_timing');
const [first, second, third] = example.queue.tasks;
first.title = 'Confirm the updated status is still visible when the verification window closes';
second.title = 'اختبار استعادة الرسائل بعد إعادة فتح التطبيق';
third.title = 'Check the combined result';
delete first.finishedAt;
delete second.startedAt;
third.attempts = 3;

export default {
  ...scene, viewport: [350, 740],
  steps: [
    { click: '[data-lead-board="finished"] h3 button' }, openSquad('pool_timing'), { text: third.title },
    squadView(4), { expect: '[data-squad-time="late-pin"] [data-squad-mark="point"]' },
    { expect: '[data-squad-time="sent-recovery"] [data-squad-mark="point"]' },
    { expect: '[data-squad-time="app"]:not(:has([data-squad-mark="span"]))' },
    squadView(3), { click: '[data-squad-node="app"]' }, { text: 'Review complete.' }, back,
    { expect: '[dir="rtl"] [data-squad-node="late-pin"]' }, { text: first.title },
    squadView(4), { expect: '[data-squad-time="final"] [data-squad-mark="span"]' },
  ],
};
