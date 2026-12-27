import scene from './squads';

export default {
  ...scene, theme: 'light', viewport: [960, 720],
  steps: [
    { click: '[data-lead-nav="pool_t3_optimizations_01"]' }, { expect: '[data-pool-task]' },
    { click: '[data-pool-task="verify-chat"] button' }, { expect: '[data-lead-nav-task="verify-chat"][aria-current="page"]' },
    { click: '[data-lead-nav-task="split-bundle"]' }, { text: 'Renderer bundle split' },
    { key: 'F2' }, { expect: 'body:not(:has(nav)) [data-squad-back]' }, { click: '[data-lead-disclosure="instructions"] button' }, { key: 'F2' }, { expect: 'nav' },
    { click: '[data-lead-nav="pool_pages_release_01"]' }, { text: 'Independent Pages review' },
  ],
};
