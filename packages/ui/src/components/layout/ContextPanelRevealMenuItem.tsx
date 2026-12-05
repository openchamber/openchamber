import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { isBrowserClientRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { traitsOf } from '@/lib/locations/traits';
import { getRevealLabelKey } from '@/lib/utils';

export const ContextPanelRevealMenuItem = ({ filePath, directory }: { filePath: string; directory: string }) => {
  const { files, runtime } = useRuntimeAPIs();
  const { t } = useI18n();
  if (!files.revealPath || isBrowserClientRuntime(runtime.platform) || traitsOf(directory).foreignDisk) return null;
  return (
    <ContextMenuItem onClick={() => {
      void files.revealPath?.(filePath).catch(() => toast.error(t('sidebarFilesTree.toast.revealFailed')));
    }}>
      <Icon name="folder-received" className="me-2 size-4" /> {t(getRevealLabelKey())}
    </ContextMenuItem>
  );
};
