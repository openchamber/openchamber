import React from 'react';
import { useOverlayContainer } from '@/hooks/useOverlayContainer';
import { OverlayContainerContext } from './overlay-container';
import { ShownEarlyContext } from './shown-early';

type Entry = {
  key: string;
  children: React.ReactNode;
};

type KeepAliveProps = {
  cacheKey: string | null;
  capacity: number;
  children: React.ReactNode;
  onBeforeHide?: () => void;
  retention?: React.ComponentType<KeepAliveRetentionProps>;
};

export type KeepAliveRetentionProps = {
  entryKey: string;
  visible: boolean;
  activeKey: string | null;
  keys: readonly string[];
  newerEntries: number;
  evict: (key: string) => void;
  children: React.ReactNode;
};

export class KeepAlive extends React.Component<KeepAliveProps> {
  getSnapshotBeforeUpdate(previous: KeepAliveProps) {
    if (previous.cacheKey !== null && previous.cacheKey !== this.props.cacheKey) {
      previous.onBeforeHide?.();
    }
    return null;
  }

  componentDidUpdate() {
    // React requires the paired lifecycle for getSnapshotBeforeUpdate.
  }

  render() {
    return <RetainedEntries {...this.props} />;
  }
}

function RetainedEntries({ cacheKey, capacity, children, retention: Retention }: KeepAliveProps) {
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new Error('KeepAlive capacity must be a positive integer');
  }

  const [entries, setEntries] = React.useState<Entry[]>([]);
  const evict = React.useCallback((key: string) => {
    setEntries((current) => current.filter((entry) => entry.key !== key));
  }, []);
  const current = entries.find((entry) => entry.key === cacheKey);
  let next = entries;
  if (cacheKey !== null && (current?.children !== children || entries.at(-1)?.key !== cacheKey)) {
    next = [
      ...entries.filter((entry) => entry.key !== cacheKey),
      { key: cacheKey, children },
    ];
  }
  if (!Retention && next.length > capacity) {
    next = next.slice(-capacity);
  }
  if (next !== entries) {
    setEntries(next);
  }

  const ordered = [...next].sort((left, right) => {
    if (left.key === right.key) return 0;
    return left.key < right.key ? -1 : 1;
  });

  const keys = ordered.map((entry) => entry.key);

  return ordered.map((entry) => {
    const visible = entry.key === cacheKey;
    const activity = <RetainedEntry visible={visible}>{entry.children}</RetainedEntry>;
    return Retention
      ? <Retention key={entry.key} entryKey={entry.key} visible={visible} activeKey={cacheKey} keys={keys} newerEntries={next.length - 1 - next.indexOf(entry)} evict={evict}>{activity}</Retention>
      : <React.Fragment key={entry.key}>{activity}</React.Fragment>;
  });
}

function RetainedEntry({ visible, children }: { visible: boolean; children: React.ReactNode }) {
  const shownEarly = React.useContext(ShownEarlyContext);
  const shown = visible || shownEarly;
  const overlays = useOverlayContainer(shown);
  return (
    <OverlayContainerContext.Provider value={overlays}>
      <React.Activity mode={shown ? 'visible' : 'hidden'}>{children}</React.Activity>
    </OverlayContainerContext.Provider>
  );
}
