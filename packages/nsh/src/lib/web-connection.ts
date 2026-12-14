const FALLBACK_SERVER = "http://localhost";

export function resolveWebConnection(pageUrl: string | null): { server: string; project: string | undefined } {
  let address: URL;
  try {
    address = new URL(pageUrl ?? FALLBACK_SERVER);
  } catch {
    return { server: FALLBACK_SERVER, project: undefined };
  }
  return {
    server: address.searchParams.get("server") || address.origin,
    project: address.searchParams.get("project") || undefined,
  };
}
