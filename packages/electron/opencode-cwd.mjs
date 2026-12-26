export const resolveManagedOpenCodeCwd = ({ env, homedir }) => {
  const configured = typeof env.OPENCHAMBER_OPENCODE_CWD === 'string'
    ? env.OPENCHAMBER_OPENCODE_CWD.trim()
    : '';
  if (configured) {
    return configured;
  }

  const home = homedir();
  return home.trim() ? home : process.cwd();
};
