import { toast } from '@/components/ui';
import { useFireworksCelebration } from '@/contexts/FireworksContext';
import { useEasterEggCopy } from '@/lib/easter-eggs/easterEggCopy';
import { netDeletionLine, pushLine } from '@/lib/easter-eggs/lines';
import { getCurrentIntlLocale, useI18n } from '@/lib/i18n';

const seed = () => Math.floor(Math.random() * 1000);

export function useCommitCelebration() {
  const { t } = useI18n();
  const { triggerFireworks } = useFireworksCelebration();
  const copy = useEasterEggCopy();

  const committed = (
    summary: { insertions: number; deletions: number },
    { pushAfter, origin, named = (message) => message }: { pushAfter?: boolean; origin?: HTMLElement; named?: (message: string) => string },
  ): boolean => {
    const line = copy ? netDeletionLine(copy, summary, getCurrentIntlLocale(), seed()) : null;
    if (line) toast.success(named(line.title), { description: line.description });
    else toast.success(named(t('gitView.toast.commitCreated')));
    if (line && !pushAfter) triggerFireworks({ kind: 'deletion', origin });
    return line !== null;
  };

  const pushed = ({ deletion, origin, named = (message) => message }: { deletion: boolean; origin?: HTMLElement; named?: (message: string) => string }) => {
    const line = copy ? pushLine(copy, new Date(), getCurrentIntlLocale(), seed()) : null;
    if (line) toast.success(named(line.title), { description: line.description });
    else toast.success(named(t('gitView.publish.succeeded')));
    triggerFireworks({ kind: deletion ? 'deletion' : 'push', origin });
  };

  return { committed, pushed };
}
