export type GetServerId = () => Promise<string | null>;

export interface ServerIdentity {
  serverId?: string;
}

export const readServerId = async (getServerId: GetServerId): Promise<string | null> => {
  try {
    return (await getServerId())?.trim() || null;
  } catch {
    return null;
  }
};

export const readServerIdentity = async (getServerId: GetServerId): Promise<ServerIdentity> => {
  const serverId = await readServerId(getServerId);
  return serverId ? { serverId } : {};
};
