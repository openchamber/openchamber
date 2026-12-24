// external: #9385 With MSYS=noglob, Git for Windows hands ssh the host in its shell quotes.
export const withoutNoglob = (env: NodeJS.ProcessEnv, platform = process.platform): NodeJS.ProcessEnv => (platform === 'win32' && env.MSYS
  ? { ...env, MSYS: env.MSYS.split(/\s+/).filter((option) => option !== 'noglob').join(' ') }
  : env);
