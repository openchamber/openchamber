import React from 'react';
import { useTabletLayout } from '@/lib/device';
import { ShownLeadStrip } from './LeadDigestRow';
import { PinnedRow } from './PinnedRow';

type Props = Omit<React.ComponentProps<typeof PinnedRow>, 'countSlot'> & {
  visible: boolean;
  compact: boolean;
  showPins: boolean;
  readOnly: boolean;
};

export function ColumnStrips({ visible, compact, showPins, readOnly, ...pins }: Props) {
  const { enabled: isTablet } = useTabletLayout();
  const [countSlot, setCountSlot] = React.useState<HTMLElement | null>(null);
  const foldPins = showPins && !isTablet && !readOnly;
  return (
    <>
      {pins.draftOpen ? null : <ShownLeadStrip visible={visible} directory={pins.directory} compact={compact} pinsSlotRef={foldPins ? setCountSlot : undefined} />}
      {showPins ? <PinnedRow {...pins} countSlot={foldPins ? countSlot : null} /> : null}
    </>
  );
}
