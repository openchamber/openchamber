import type { ComponentProps } from 'react';
import { machineGlyphs, useThisMachineIcon } from '@/lib/locations/machine-icons';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { Icon } from './Icon';

type Props = Omit<ComponentProps<typeof Icon>, 'name'> & { nodeId: string | null | undefined };

export function MachineIcon({ nodeId, ...props }: Props) {
  const local = !nodeId || nodeId === 'local';
  const here = useThisMachineIcon(icon => local ? icon : undefined);
  const remote = useNodesStore(state => nodeId && !local ? state.nodes.get(nodeId)?.icon : undefined);
  return <Icon name={machineGlyphs[here ?? remote ?? 'server']} {...props} />;
}
