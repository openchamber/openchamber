const MOUSE_PRESS_EVENTS = ['mousedown', 'mouseup'] as const;

export const swallowGestureClick = ({ mousePress = false }: { mousePress?: boolean } = {}): void => {
  let timer = 0;
  const pressEvents = mousePress ? MOUSE_PRESS_EVENTS : [];
  const disarm = () => {
    window.clearTimeout(timer);
    for (const type of pressEvents) window.removeEventListener(type, drop, true);
    window.removeEventListener('click', swallow, true);
    window.removeEventListener('pointerdown', disarm, true);
    window.removeEventListener('pointerup', release, true);
  };
  const drop = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const swallow = (click: MouseEvent) => {
    drop(click);
    disarm();
  };
  const release = () => {
    timer = window.setTimeout(disarm, 400);
  };
  for (const type of pressEvents) window.addEventListener(type, drop, true);
  window.addEventListener('click', swallow, true);
  window.addEventListener('pointerdown', disarm, true);
  window.addEventListener('pointerup', release, true);
};
