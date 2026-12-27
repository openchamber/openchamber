import { useI18nStore } from '@/lib/i18n';
import { dict } from '@/lib/i18n/messages/ar';
import scene from './squads';

useI18nStore.setState({ locale: 'ar', dictionary: dict });
document.documentElement.dir = 'rtl';

export default {
  ...scene, steps: [
    { click: '[data-lead-board="finished"] h3 button' }, { click: '[data-lead-pool="pool_legacy_pages_01"] button' },
    { click: '[data-pool-task="migrate.pill-css"] button' }, { click: '[data-lead-disclosure="worker:task"] button' },
    { text: 'engineeringengineering' }, { click: '[data-lead-disclosure="instructions"] button' },
    { text: 'Legacy pill uses shared surface tokens.' },
  ],
};
