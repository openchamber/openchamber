import scene, { back, openSquad, squadView } from './squads';

export default {
  ...scene, viewport: [350, 740],
  steps: [
    openSquad('pool_pages_release_01'), { text: 'Needs the lead' }, { click: '[data-pool-task="pages-review"] button' },
    { text: 'Should the separate review block release' }, { text: 'Full instructions' }, back,
    { expect: '[data-pool-task]' }, squadView(5), { text: 'Wide layout spacing, Narrow layout spacing' }, back,
    { click: '[data-lead-board="finished"] h3 button' }, openSquad('pool_verification'), { text: 'Closed' },
    { text: 'Independent tests' }, squadView(3), { text: 'Ship' }, { click: '[data-squad-node="test"]' }, { text: 'Full instructions' }, back,
    { expect: 'ol:only-of-type > li:first-child [data-squad-node="build"]' },
    { expect: 'ol:only-of-type > li:nth-child(2) [data-squad-node="test"]' },
    { expect: 'ol:only-of-type > li:nth-child(3):last-child [data-squad-node="ship"]' },
  ],
};
