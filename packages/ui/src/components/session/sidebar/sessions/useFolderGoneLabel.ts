import { useI18n } from '@/lib/i18n/useI18n';
import { useFolderGone } from '@/lib/locations/folderPresence';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodeMark } from '@/lib/locations/nodes-store';

export function useFolderGoneLabel(directory: string | null | undefined): string | null {
  const { t } = useI18n();
  const gone = useFolderGone(directory);
  const nodeId = nodeIdOfLocation(directory);
  const machine = useNodeMark(nodeId)?.name;
  if (!gone) return null;
  return nodeId ? t('sessions.folderGone.markOnMachine', { machine: machine || t('sessions.sidebar.group.machine') }) : t('sessions.folderGone.mark');
}
