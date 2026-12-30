import scene, { back, openSquad, squadView } from './squads';

const past = { click: '[data-lead-board="finished"] h3 button' };

export default {
  ...scene, viewport: [350, 740],
  steps: [
    openSquad('pool_pages_release_01'), { expect: '[data-pool-task]' }, squadView(3), { expect: '[data-squad-node="pages-pin-flow"]' }, back,
    openSquad('pool_t3_optimizations_01'), { expect: '[data-pool-task]' }, squadView(4),
    { click: '[data-squad-time="measure-chat-switch"]' }, { text: 'Attempt 2' }, back,
    { expect: '[data-squad-time="measure-chat-switch"] [data-squad-attempt="2"]' }, back,
    past, openSquad('pool_t3_audit_01'), { text: 'Synthesize audit findings' }, squadView(3), { expect: '[data-squad-node="audit-cache"]' }, back,
    openSquad('pool_legacy_pages_01'), { text: 'Drop legacy banner' }, squadView(4), { text: 'Timing unavailable' },
    { expect: '[data-lead-results]:not(:has([data-squad-time]))' }, back,
    openSquad('pool_timing'), { text: 'Late pin' }, squadView(4), { expect: '[data-squad-time="final"] [data-squad-mark="span"]' },
    { click: '[data-squad-time="app"]' }, { text: 'Review complete.' }, back, { expect: '[data-squad-time="sent-recovery"]' },
    squadView(3), { click: '[data-squad-node="app"]' }, { text: 'Review complete.' }, back, { expect: '[data-squad-node="final"]' },
  ],
};
