export const upstreamKeyOfNode = (id: string) => `node:${id}`;
export const nodeIdOfUpstreamKey = (key: string) => key.startsWith('node:') ? key.slice(5) : null;
export const atSamePathInRepository = (a: string | undefined, b: string | undefined) =>
  a === undefined || b === undefined || a === b;
