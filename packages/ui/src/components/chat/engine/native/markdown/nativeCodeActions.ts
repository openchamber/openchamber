import { PRESSED_CLASS } from '@/components/ui/action-toolbar';
import { buttonVariants } from '@/components/ui/button-variants';
import { copyTextToClipboard } from '@/lib/clipboard';
import type { useI18n } from '@/lib/i18n';
import { afterDelay } from '@/lib/timing/afterDelay';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { ensureSpriteSymbol } from '@/components/icon/iconSprite';
import type { IconName } from '@/components/icon/icons';
import { el, iconElement, islandHost, syncAttribute, syncClass } from '../dom';
import { limitCodeActionBlur } from './codeActionBlur';

const buttonClass = cn(buttonVariants({ variant: 'ghost', size: 'xs' }));
const pressedClass = cn(buttonVariants({ variant: 'ghost', size: 'xs', className: PRESSED_CLASS }));

function codeButton(icon: IconName): HTMLButtonElement {
  const button = el('button', buttonClass, { type: 'button', 'data-slot': 'button', 'data-size': 'xs', 'data-export-ignore': 'true' });
  button.append(iconElement(icon, 'size-3.5'));
  return button;
}

export function syncCommandHosts(actions: HTMLElement, card: HTMLElement, attach: (host: HTMLElement, output: HTMLElement) => () => void) {
  let detach: (() => void) | undefined;
  return (visible: boolean) => {
    if (!visible) {
      detach?.();
      detach = undefined;
    } else if (!detach) {
      const host = islandHost('span');
      const output = islandHost();
      actions.prepend(host);
      card.append(output);
      const remove = attach(host, output);
      detach = () => { remove(); host.remove(); output.remove(); };
    }
  };
}

function syncLabel(button: HTMLButtonElement, label: string): void {
  syncAttribute(button, 'aria-label', label);
  syncAttribute(button, 'data-row-tooltip', label);
}

export function createCodeActions(proposal: boolean, source: () => string, t: ReturnType<typeof useI18n>['t']) {
  const element = el('div', 'pointer-events-auto flex shrink-0 items-center gap-2 rounded-md border border-sidebar bg-sidebar/80 px-1.5 py-1 supports-[backdrop-filter]:bg-sidebar/70 supports-[backdrop-filter]:backdrop-blur', {
    'data-streamdown': 'code-block-actions',
  });
  const stopBlurObservation = limitCodeActionBlur(element);
  const wrap = proposal ? null : codeButton('text-wrap');
  const copy = codeButton('file-copy');
  const copyIcon = copy.querySelector('use');
  if (wrap) element.append(wrap);
  element.append(copy);

  let copied = false;
  let disposed = false;
  let cancelReset: (() => void) | undefined;
  const sync = () => {
    if (wrap) {
      const pressed = useUIStore.getState().codeBlockLineWrap;
      syncClass(wrap, pressed ? pressedClass : buttonClass);
      syncAttribute(wrap, 'aria-pressed', String(pressed));
      syncLabel(wrap, t(pressed ? 'markdownRenderer.code.actions.disableWrapTitle' : 'markdownRenderer.code.actions.enableWrapTitle'));
    }
    syncLabel(copy, t(copied ? 'markdownRenderer.code.actions.copiedTitle' : 'markdownRenderer.code.actions.copyTitle'));
  };
  const setCopied = (next: boolean) => {
    if (copied === next) return;
    copied = next;
    if (copyIcon) {
      const icon = next ? 'check' : 'file-copy';
      ensureSpriteSymbol(icon);
      syncAttribute(copyIcon, 'href', `#oc-${icon}`);
    }
    sync();
  };
  const toggleWrap = () => {
    const state = useUIStore.getState();
    state.setCodeBlockLineWrap(!state.codeBlockLineWrap);
  };
  const copySource = async () => {
    const result = await copyTextToClipboard(source());
    if (!result.ok || disposed) return;
    setCopied(true);
    cancelReset?.();
    cancelReset = afterDelay(2000, () => setCopied(false));
  };
  wrap?.addEventListener('click', toggleWrap);
  copy.addEventListener('click', copySource);
  sync();
  return {
    element,
    sync,
    dispose() {
      disposed = true;
      stopBlurObservation();
      cancelReset?.();
      wrap?.removeEventListener('click', toggleWrap);
      copy.removeEventListener('click', copySource);
    },
  };
}
