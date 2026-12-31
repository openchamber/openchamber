export async function assertMayStart(check?: () => Promise<boolean>) {
  if (!check || await check()) return;
  throw new Error('This run was refused before it started');
}
