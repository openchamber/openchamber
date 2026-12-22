import scene from './squads';

export default {
  ...scene, theme: 'light', viewport: [525, 720],
  steps: [
    { text: 'Completed directions' }, { text: 'Shown: 40' },
    { click: '[data-lead-completed]' }, { click: '[data-lead-section="sources"] h3 button' },
    { click: '[data-lead-disclosure="source:0"] button' },
    { click: '[data-lead-pool]:first-of-type' }, { text: 'Overview' }, { click: '[data-squad-back]' },
    { text: 'Check passed.' }, { click: '[data-lead-direction="Pages"]' }, { text: 'Pages verified.' },
    { click: '[data-lead-pool="pool_pages_release_01"]' }, { click: '[data-squad-back]' }, { text: 'Pages verified.' },
    { click: '[data-lead-all-squads]' }, { text: 'Squads · 3' },
    { click: '[data-lead-pool="pool_legacy_pages_01"]' }, { click: '[data-lead-disclosure="goal"] button' },
    { click: '[data-pool-task="migrate.pill-css"]' }, { click: '[data-lead-disclosure="worker:task"] button' },
    { text: 'engineeringengineering' }, { click: '[data-squad-back]' }, { text: 'Legacy Pages cleanup run' },
    { click: '[data-pool-task="fix_pin_pill_v2"]' }, { text: 'Legacy PIN and pill handoff cleaned up.' },
    { click: '[data-lead-disclosure="instructions"] button' }, { text: 'Legacy copy stays unchanged' },
  ],
};
