import React from 'react';
import { readThisMachine } from '@/lib/locations/nodes-api';

export function useThisMachineName() {
  const [name, setName] = React.useState<string | null>(null);
  React.useEffect(() => {
    const request = new AbortController();
    readThisMachine(request.signal).then((status) => setName(status.name ?? null), () => undefined);
    return () => request.abort();
  }, []);
  return name;
}
