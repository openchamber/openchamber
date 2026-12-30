const REPEAT_TAP_MS = 400;
const REPEAT_TAP_RADIUS_PX = 36;

const isKeyboardClick = ({ detail }: Pick<MouseEvent, 'detail'>): boolean => detail === 0;

export const swallowRepeatTap = (tap: Pick<MouseEvent, 'clientX' | 'clientY' | 'timeStamp' | 'detail'>): void => {
  if (isKeyboardClick(tap)) return;
  const { clientX, clientY, timeStamp } = tap;
  const swallow = (click: MouseEvent) => {
    if (click.timeStamp - timeStamp > REPEAT_TAP_MS) {
      window.removeEventListener('click', swallow, true);
      return;
    }
    if (isKeyboardClick(click) || Math.hypot(click.clientX - clientX, click.clientY - clientY) > REPEAT_TAP_RADIUS_PX) return;
    click.preventDefault();
    click.stopPropagation();
  };
  window.addEventListener('click', swallow, true);
};
