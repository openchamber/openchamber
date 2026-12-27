import scene from './squads';

const back = { click: '[data-squad-back]' };

export default {
  ...scene, viewport: [350, 740],
  steps: [
    { click: '[data-lead-pool="pool_pages_release_01"]' }, { text: 'Audit finished Pages work' },
    { click: '[data-squad-view="graph"]' }, { expect: '[data-squad-node="pages-pin-flow"]' }, back, back,
    { click: '[data-lead-pool="pool_t3_optimizations_01"]' }, { text: 'Measure chat switch time' }, { click: '[data-squad-view="time"]' },
    { click: '[data-squad-time="measure-chat-switch"]' }, { text: 'Attempt 2' }, { click: '[data-squad-back]' },
    { expect: '[data-squad-time="measure-chat-switch"] [data-squad-attempt="2"]' }, back, back,
    { click: '[data-lead-board="finished"] h3 button' }, { click: '[data-lead-pool="pool_t3_audit_01"]' }, { text: 'Synthesize audit findings' },
    { click: '[data-squad-view="graph"]' }, { expect: '[data-squad-node="synthesis"]' }, back, back,
    { click: '[data-lead-pool="pool_legacy_pages_01"]' }, { text: 'Task 3' },
    { click: '[data-squad-view="time"]' }, { text: 'Timing unavailable' }, { expect: '[data-lead-results]:not(:has([data-squad-time]))' }, back, back,
    { click: '[data-lead-pool="pool_timing"]' }, { text: 'Task 6' },
    { click: '[data-squad-view="time"]' }, { expect: '[data-squad-time="final"] [data-squad-mark="span"]' },
    { click: '[data-squad-time="app"]' }, { text: 'Review complete.' }, { click: '[data-squad-back]' },
    { expect: '[data-squad-time="sent-recovery"]' },
    { click: '[data-squad-back]' }, { click: '[data-squad-view="graph"]' },
    { click: '[data-squad-node="app"]' }, { text: 'Review complete.' }, { click: '[data-squad-back]' },
    { expect: '[data-squad-node="final"]' },
  ],
};
