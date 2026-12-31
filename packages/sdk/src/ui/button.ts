import { announce, button, el, ensureStyle, setAttr, setText, type Handle } from './dom.ts';
import { icon } from './icons.ts';
import { UI_CSS } from './style.ts';

export type ButtonVariant = 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'destructive-confirm';
export type ButtonSize = 'default' | 'sm' | 'xs';

export type ButtonProps = {
  label: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  success?: string | null;
  onClick: () => void;
};

export type ButtonHandle = Handle<ButtonProps>;

const ring = (): HTMLSpanElement => el('span', 'oc-sdk-spinner-ring');

export const mountButton = (root: Element, initial: ButtonProps): ButtonHandle => {
  ensureStyle(UI_CSS);
  let props = initial;
  const node = button('oc-sdk oc-sdk-btn');
  const label = el('span', 'oc-sdk-btn-label');
  const state = el('span', 'oc-sdk-btn-state');
  state.setAttribute('aria-hidden', 'true');
  let announced: string | null = null;
  node.append(label);
  root.append(node);

  const paint = (): void => {
    node.dataset.variant = props.variant ?? 'default';
    node.dataset.size = props.size ?? 'default';
    node.disabled = Boolean(props.disabled) || Boolean(props.loading);
    node.dataset.loading = props.loading ? 'true' : 'false';
    node.setAttribute('aria-busy', props.loading ? 'true' : 'false');
    const success = props.loading ? null : props.success || null;
    const feedback = props.loading ? 'loading' : success ? 'success' : null;
    if (feedback !== (node.dataset.feedback ?? null)) {
      setAttr(node, 'data-feedback', feedback);
      if (feedback) {
        state.replaceChildren(feedback === 'loading' ? ring() : icon('check', 16));
        node.append(state);
      } else {
        state.remove();
      }
    }
    if (success && success !== announced) announce(success);
    announced = success;
    setText(label, props.label);
  };

  const onClick = (): void => {
    if (props.disabled || props.loading) {
      return;
    }
    props.onClick();
  };
  node.addEventListener('click', onClick);
  paint();

  return {
    update: (next) => {
      props = { ...props, ...next };
      paint();
    },
    dispose: () => {
      node.removeEventListener('click', onClick);
      node.remove();
    },
  };
};
