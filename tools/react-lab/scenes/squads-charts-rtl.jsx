import scene from './squads-rtl';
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
    { click: '[data-lead-all-squads]' }, { click: '[data-lead-pool="pool_timing"]' }, { text: third.title },
    { click: '[data-squad-view="time"]' }, { expect: '[data-squad-time="late-pin"] [data-squad-mark="point"]' },
    { expect: '[data-squad-time="sent-recovery"] [data-squad-mark="point"]' },
    { expect: '[data-squad-time="app"]:not(:has([data-squad-mark="span"]))' },
    { click: '[data-squad-back]' }, { text: third.title }, { click: '[data-squad-view="graph"]' },
    { click: '[data-squad-node="app"]' }, { text: 'Review complete.' }, { click: '[data-squad-back]' },
    { expect: '[dir="rtl"] [data-squad-node="late-pin"]' }, { text: first.title },
    { click: '[data-squad-back]' }, { text: third.title }, { click: '[data-squad-view="time"]' },
    { expect: '[data-squad-time="final"] [data-squad-mark="span"]' },
  ],
};
