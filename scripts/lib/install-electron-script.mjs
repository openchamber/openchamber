const quote = (value) => `'${String(value).replaceAll("'", "'\\''")}'`;

export const installElectronScript = ({ built, installed, appId, waitForPid, lock, openCommand = 'open', notifyCommand = null }) => {
  const notify = (message) => (notifyCommand ? `${notifyCommand} ${quote(message)}` : `osascript -e ${quote(`display notification "${message}" with title "oc-dev"`)} >/dev/null 2>&1`);
  const fail = (message) => `{ ${notify(message)}; exit 1; }`;
  const app = quote(installed);
  const fresh = quote(`${installed}.new`);
  const previous = quote(`${installed}.previous`);
  return [
    `while kill -0 ${waitForPid} 2>/dev/null; do sleep 0.2; done`,
    `mkdir ${quote(lock)} 2>/dev/null || ${fail('Another desktop rebuild is installing.')}`,
    `trap ${quote(`rmdir ${quote(lock)}`)} EXIT`,
    `running() { [ "$(osascript -e ${quote(`application id "${appId}" is running`)} 2>/dev/null)" = true ]; }`,
    `osascript -e ${quote(`if application id "${appId}" is running then tell application id "${appId}" to quit`)} >/dev/null 2>&1 || true`,
    `for i in $(seq 1 120); do running || break; sleep 1; done`,
    `if running; then ${fail('OpenChamber did not quit, so the new build was not installed.')}; fi`,
    `if pgrep -x ShipIt >/dev/null; then ${fail('An OpenChamber update is installing. Run Rebuild desktop app again after it finishes.')}; fi`,
    `rm -rf ${fresh} && ditto ${quote(built)} ${fresh} || ${fail('Copying the new build failed; the installed app is unchanged.')}`,
    `rm -rf ${previous} && mv ${app} ${previous} || ${fail('Could not move the installed app aside; it is unchanged.')}`,
    `mv ${fresh} ${app} || { mv ${previous} ${app}; ${notify('Installing the new build failed; the previous app is back.')}; exit 1; }`,
    `rm -rf ${previous}`,
    `${openCommand} ${app}`,
  ].join('\n');
};
