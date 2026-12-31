export function withoutNoglob(env: NodeJS.ProcessEnv, platform = process.platform) {
  if (platform !== 'win32' || !env.MSYS) return env;
  const options = env.MSYS.split(/\s+/);
  return { ...env, MSYS: options.filter(option => option !== 'noglob').join(' ') };
}
