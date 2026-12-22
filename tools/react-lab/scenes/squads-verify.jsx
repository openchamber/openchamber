import scene from './squads';

export default {
  ...scene, viewport: [350, 740],
  steps: [
    { click: '[data-lead-pool="pool_pages_release_01"]' }, { text: 'Audit finished Pages work' },
    { text: 'Needs the lead' }, { click: '[data-pool-task="pages-review"]' },
    { text: 'Needs the lead' }, { text: 'Full instructions' }, { click: '[data-squad-back]' }, { text: 'Audit finished Pages work' },
    { click: '[data-squad-view="messages"]' }, { text: 'Wide layout spacing, Narrow layout spacing' },
    { click: '[data-squad-back]' }, { click: '[data-squad-back]' },
    { click: '[data-lead-all-squads]' }, { text: 'Closed' }, { click: '[data-lead-pool="pool_verification"]' }, { text: 'Closed ·' },
    { text: 'Independent tests' }, { click: '[data-squad-view="graph"]' }, { text: 'Ship' },
    { click: '[data-squad-node="test"]' }, { text: 'Full instructions' }, { click: '[data-squad-back]' },
    { expect: 'ol:only-of-type > li:first-child [data-squad-node="build"]' },
    { expect: 'ol:only-of-type > li:nth-child(2) [data-squad-node="test"]' },
    { expect: 'ol:only-of-type > li:nth-child(3):last-child [data-squad-node="ship"]' },
  ],
};
