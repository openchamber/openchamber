const quote = (value) => `'${String(value).replaceAll("'", "'\\''")}'`;

export const installElectronScript = ({ built, installed, waitForPid, lock, openCommand = 'open', notifyCommand = null }) => {
  const notify = (message) => (notifyCommand ? `${notifyCommand} ${quote(message)}` : `osascript -e ${quote(`display notification "${message}" with title "oc-dev"`)} >/dev/null 2>&1`);
  const fail = (message) => `{ ${notify(message)}; exit 1; }`;
  const app = quote(installed);
  const fresh = quote(`${installed}.new`);
  const previous = quote(`${installed}.previous`);
  const executable = quote(`${installed}/Contents/MacOS/${installed.split('/').pop().replace(/\.app$/, '')}`);
  const restore = `rm -rf ${app}; if [ -d ${previous} ]; then mv ${previous} ${app}; fi`;
  return [
    `while kill -0 ${waitForPid} 2>/dev/null; do sleep 0.2; done`,
    `mkdir ${quote(lock)} 2>/dev/null || ${fail('Another desktop rebuild is installing.')}`,
    `trap ${quote(`rmdir ${quote(lock)}`)} EXIT`,
    `app_pids() { ps -axo pid=,ppid=,comm= | awk -v exe=${executable} '{ comm[$1] = $3; parent[$1] = $2 } END { for (pid in comm) if (comm[pid] == exe && comm[parent[pid]] != exe) print pid }'; }`,
    `pids=$(app_pids); if [ -n "$pids" ]; then kill -TERM $pids; fi`,
    `for i in $(seq 1 120); do [ -z "$(app_pids)" ] && break; sleep 1; done`,
    `if [ -n "$(app_pids)" ]; then ${fail('OpenChamber did not quit, so the new build was not installed.')}; fi`,
    `if pgrep -x ShipIt >/dev/null; then ${fail('An OpenChamber update is installing. Run Rebuild desktop app again after it finishes.')}; fi`,
    `rm -rf ${fresh} && ditto ${quote(built)} ${fresh} || ${fail('Copying the new build failed; the installed app is unchanged.')}`,
    `rm -rf ${previous}`,
    `if [ -e ${app} ]; then mv ${app} ${previous} || ${fail('Could not move the installed app aside; it is unchanged.')}; fi`,
    `mv ${fresh} ${app} || { ${restore}; ${notify('Installing the new build failed; the previous app is back.')}; exit 1; }`,
    `${openCommand} ${app} || { ${restore}; ${notify('The new build did not open; the previous app is back.')}; exit 1; }`,
    `rm -rf ${previous}`,
  ].join('\n');
};
