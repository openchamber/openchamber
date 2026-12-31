type Getter = () => Promise<string | null>;

export async function readServerId(get: Getter) {
  try {
    const value = await get();
    return value?.trim() || null;
  } catch {
    return null;
  }
}

export async function readServerIdentity(get: Getter) {
  const serverId = await readServerId(get);
  return serverId === null ? {} : { serverId };
}
