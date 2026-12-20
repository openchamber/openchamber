export const shownId = (id: string) => id.replace(/^pool_/, 'squad_');
export const storedId = (id: string) => id.replace(/^squad_/, 'pool_');
export const shownEvidenceId = (id: string) => id.replace(/^pool:(?:pool_)?/, (prefix) => prefix.replaceAll('pool', 'squad'));

export const shown = <Summary extends { poolId: string }>({ poolId, ...rest }: Summary) => ({ squadId: shownId(poolId), ...rest });

export const shownNote = (text: string) => text
  .replace(/^Pool pool_/, 'Squad squad_')
  .replace(/^(Squad squad_\S+ \w+\. Read )pool\.result/, '$1squad.result')
  .replace(/\nUse pool\.answer with poolId and pool:\{key,answer\}\.$/, '\nUse squad.answer with squadId and squad:{key,answer}.');
