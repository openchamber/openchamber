import { useI18n, type I18nKey } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodeMark } from '@/lib/locations/nodes-store';

export function FolderFailureText({ directory, fallbackKey }: { directory: string | null | undefined; fallbackKey: I18nKey }) {
  const { t } = useI18n();
  const machine = useNodeMark(nodeIdOfLocation(directory));
  return <>{machine ? t('sessions.sidebar.group.empty.machineFolderFailed', { machine: machine.name }) : t(fallbackKey)}</>;
}
