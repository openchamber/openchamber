import scene from './squads';

export default {
  ...scene, theme: 'light', viewport: [525, 900],
  steps: [{ text: 'Verify the production bundle' }, { expect: '[data-lead-board="squads"] li' }, { text: 'Settings search' }],
};
