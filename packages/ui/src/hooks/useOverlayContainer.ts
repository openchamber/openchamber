import React from 'react';
import { OverlayContainerContext } from '@/components/ui/overlay-container';

// external: https://react.dev/reference/react/Activity a hidden Activity hides its own DOM and disconnects its effects, but what it portalled elsewhere stays on screen.
export function useOverlayContainer(visible: boolean): HTMLElement {
  const parent = React.useContext(OverlayContainerContext);
  const [container] = React.useState(() => document.createElement('div'));
  React.useLayoutEffect(() => {
    (parent ?? document.body).appendChild(container);
    return () => container.remove();
  }, [container, parent]);
  React.useLayoutEffect(() => {
    container.hidden = !visible;
  }, [container, visible]);
  return container;
}
