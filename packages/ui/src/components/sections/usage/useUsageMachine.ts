import { isVSCodeRuntime } from '@/lib/desktop';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { useSettingsTarget } from '@/lib/settings/machine-target';
import type { QuotaMachine } from '@/stores/useQuotaStore';

export function useUsageMachine(): { machine: QuotaMachine; online: boolean; name: string | null; reach: string | null } {
  const target = useSettingsTarget('usage', 'machine');
  const node = useNodesStore((state) => (target.machine ? state.nodes.get(target.machine) : undefined));
  if (isVSCodeRuntime() || !target.machine) return { machine: null, online: true, name: null, reach: null };
  return { machine: target.machine, online: target.available, name: node?.name ?? null, reach: target.pending ? 'checking' : node?.reach ?? null };
}
