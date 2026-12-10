import { useI18n } from '@/lib/i18n/useI18n';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';

export const useManagedByText = (): string => {
  const { t } = useI18n();
  const organization = useEnterprisePolicyStore((state) => state.organization);
  return organization
    ? t('settings.enterprise.managedBy', { organization })
    : t('settings.enterprise.managedByAdministrator');
};
