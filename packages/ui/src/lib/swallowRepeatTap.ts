const REPEAT_TAP_MS = 400;
const REPEAT_TAP_RADIUS_PX = 36;

type Tap = Pick<MouseEvent, 'clientX' | 'clientY' | 'timeStamp' | 'detail'>;

const isKeyboardClick = ({ detail }: Pick<MouseEvent, 'detail'>): boolean => detail === 0;

const swallowTaps = (since: number, covers: (tap: MouseEvent) => boolean): void => {
  const swallow = (click: MouseEvent) => {
    if (click.timeStamp - since > REPEAT_TAP_MS) {
      window.removeEventListener('click', swallow, true);
      return;
    }
    if (isKeyboardClick(click) || !covers(click)) return;
    click.preventDefault();
    click.stopPropagation();
  };
  window.addEventListener('click', swallow, true);
};

export const swallowRepeatTap = (tap: Tap): void => {
  if (isKeyboardClick(tap)) return;
  const { clientX, clientY, timeStamp } = tap;
  swallowTaps(timeStamp, (click) => Math.hypot(click.clientX - clientX, click.clientY - clientY) <= REPEAT_TAP_RADIUS_PX);
};

export const swallowLateTap = (place: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width'>): void => {
  if (place.width === 0) return;
  swallowTaps(performance.now(), (click) => click.clientX >= place.left && click.clientX <= place.right
    && click.clientY >= place.top && click.clientY <= place.bottom
    && !(click.target instanceof Element && click.target.closest('.composer-alternate-send')));
};

export const swallowTapsAfterLeaving = (button: HTMLButtonElement) => () => swallowLateTap(button.getBoundingClientRect());
