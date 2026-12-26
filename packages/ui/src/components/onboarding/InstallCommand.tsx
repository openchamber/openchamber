import { Icon } from '@/components/icon/Icon';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { useTransientFlag } from '@/hooks/useTransientFlag';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const INSTALL_COMMAND = 'curl -fsSL https://opencode.ai/v2/install | bash';
const WINDOWS_INSTALL_COMMAND = 'npm install -g @opencode/cli';

export function InstallCommand({ windows, className }: { windows: boolean; className?: string }) {
  const { t } = useI18n();
  const [copied, confirmCopied] = useTransientFlag();
  const copyLabel = t('onboarding.common.copyToClipboard');

  const copy = async () => {
    const result = await copyTextToClipboard(windows ? WINDOWS_INSTALL_COMMAND : INSTALL_COMMAND);
    if (result.ok) confirmCopied();
    else console.error('Failed to copy:', result.error);
  };

  return (
    <div className={cn('oc-tile flex min-w-0 items-center gap-3 rounded-[var(--oc-radius-tile)] px-4 py-3 font-mono text-sm forced-colors:border', className)}>
      <ScrollableOverlay as="code" dir="ltr" outerClassName="overlay-scrollbar-wrapper--no-gutter flex-1 min-w-0" fillContainer={false} className="text-start whitespace-nowrap">
        {windows ? (
          <span className="text-[var(--syntax-keyword)]">{WINDOWS_INSTALL_COMMAND}</span>
        ) : (
          <>
            <span className="text-[var(--syntax-keyword)]">curl</span>
            <span className="text-muted-foreground"> -fsSL </span>
            <span className="text-[var(--syntax-string)]">https://opencode.ai/v2/install</span>
            <span className="text-muted-foreground"> | </span>
            <span className="text-[var(--syntax-keyword)]">bash</span>
          </>
        )}
      </ScrollableOverlay>
      <button
        type="button"
        onClick={() => void copy()}
        className="relative inline-flex shrink-0 items-center text-muted-foreground transition-colors before:absolute before:-inset-2 hover:text-foreground"
        title={copyLabel}
        aria-label={copyLabel}
      >
        <Icon name={copied ? 'check' : 'file-copy'} className="size-4" />
      </button>
      <span role="status" className="sr-only">{copied ? t('onboarding.common.status.copiedToClipboard') : null}</span>
    </div>
  );
}
