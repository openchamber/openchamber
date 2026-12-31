import { lstatSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';

export function checkProfile() {
  const base = process.env.OC_TEST_ROOT;
  const refuse = () => {
    console.error('Test profile isolation failed. Run through isolated.sh.');
    process.exit(78);
  };
  if (!/^\/tmp\/opencode\/oc-test-[A-Za-z0-9]{8}$/.test(base) || homedir() !== `${base}/home`) refuse();
  const paths = { HOME: 'home', USERPROFILE: 'home', XDG_CONFIG_HOME: 'config', XDG_DATA_HOME: 'data',
    XDG_CACHE_HOME: 'cache', XDG_STATE_HOME: 'state', XDG_RUNTIME_DIR: 'runtime',
    OPENCHAMBER_DATA_DIR: 'chamber', OPENCODE_CONFIG_DIR: 'opencode' };
  for (const [key, name] of Object.entries(paths)) if (process.env[key] !== `${base}/${name}`) refuse();
  try {
    for (const path of [base, ...new Set(Object.values(paths).map(name => `${base}/${name}`))]) {
      const stat = lstatSync(path);
      if (realpathSync(path) !== path || !stat.isDirectory() || stat.uid !== process.geteuid() || (stat.mode & 0o777) !== 0o700) refuse();
    }
  } catch { refuse(); }
}
checkProfile();
