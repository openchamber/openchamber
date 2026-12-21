export function skillRequest(url: URL, method: string, body: unknown, directory?: string) {
  const name = decodeURIComponent(url.pathname.slice('/api/config/skills/'.length));
  const location = method === 'DELETE' ? {
    scope: url.searchParams.get('scope'),
    source: url.searchParams.get('source'),
    installationId: url.searchParams.get('installationId') ?? undefined,
    directory,
  } : undefined;
  return { method, name, body, location };
}
