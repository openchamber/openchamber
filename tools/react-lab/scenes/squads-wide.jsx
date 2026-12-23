import scene from './squads';

export default {
  ...scene, theme: 'light', viewport: [960, 720],
  steps: [
    { click: '[data-lead-pool="pool_t3_optimizations_01"]' }, { text: 'Measure chat switch time' },
    { click: '[data-lead-disclosure="goal"] button' }, { text: 'Cut T3 transfer size' },
    { key: 'F2' }, { expect: 'body:not(:has(nav)) [data-lead-disclosure="goal"] [aria-expanded="true"]' },
    { key: 'F2' }, { expect: 'nav' }, { key: 'F3' }, { expect: '[data-lead-all-squads]' },
    { click: 'nav [data-lead-direction="Pages"]' }, { text: 'Pages verified.' },
    { click: '[data-lead-pool="pool_pages_release_01"]' }, { click: '[data-lead-squads]' },
    { click: '[data-squad-back]' }, { expect: '[data-lead-completed]' },
    { click: '[data-lead-squads]' }, { click: '[data-lead-pool="pool_pages_release_01"]' },
    { text: 'Audit finished Pages work' }, { click: '[data-squad-view="graph"]' }, { click: '[data-squad-node="pages-pin-flow"]' },
    { text: 'Dependencies' }, { click: '[data-squad-back]' }, { expect: 'ol li button' }, { click: '[data-squad-back]' },
    { text: 'Audit finished Pages work' }, { click: '[data-squad-view="time"]' }, { click: '[data-squad-time="pages-audit"]' },
    { text: 'Timeline' }, { click: '[data-squad-back]' }, { expect: '[data-squad-time="pages-audit"]' }, { click: '[data-squad-back]' },
    { text: 'Audit finished Pages work' },
    { click: '[data-squad-view="messages"]' }, { text: 'The linked acceptance run passed' },
    { text: 'Wide layout spacing, Narrow layout spacing' },
    { click: '[data-squad-back]' }, { click: '[data-pool-task="pages-audit"]' }, { text: 'Findings' },
    { click: '[data-lead-disclosure^="file:"]:first-of-type > button' }, { expect: 'img' },
    { click: '[data-lead-squads]' }, { click: '[data-lead-pool="pool_t3_audit_01"]' }, { text: 'Synthesize audit findings' },
    { click: '[data-squad-view="graph"]' }, { expect: '[data-squad-node="synthesis"]' },
    { click: '[data-lead-squads]' }, { click: '[data-lead-pool="pool_timing"]' }, { text: 'Task 6' },
    { click: '[data-squad-view="time"]' }, { expect: '[data-squad-time="final"] [data-squad-mark="span"]' },
  ],
};
