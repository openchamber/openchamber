import { isVSCodeRuntime } from '@/lib/desktop';
import type { SearchScope } from '@/lib/search/omniQuery';
import { useUIStore } from '@/stores/useUIStore';

const NO_SCOPES: readonly SearchScope[] = [];
const MESSAGE_SCOPES: readonly SearchScope[] = ['everything', 'titles', 'user', 'assistant'];

export function useSearchScopes(): readonly SearchScope[] {
  const messageSearch = useUIStore((state) => state.messageSearchEnabled);
  if (!messageSearch || isVSCodeRuntime()) return NO_SCOPES;
  return MESSAGE_SCOPES;
}

export const effectiveSearchScope = (scope: SearchScope, scopes: readonly SearchScope[]): SearchScope => (
  scopes.includes(scope) ? scope : 'everything'
);
