import React from 'react';

import { registerBackLayer } from '@/lib/mobileBackLayers';

export const useBackLayerDismiss = (active: boolean, onDismiss: () => void): void => {
  const onDismissRef = React.useRef(onDismiss);
  onDismissRef.current = onDismiss;
  React.useEffect(() => (active ? registerBackLayer(() => onDismissRef.current()) : undefined), [active]);
};
