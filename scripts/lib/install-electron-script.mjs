const quote = (value) => `'${String(value).replaceAll("'", "'\\''")}'`;

const NOTIFIER = 'Contents/Helpers/OpenChamber Notifications.app/Contents/MacOS/OpenChamber Notifications';

export const installElectronScript = ({ built, installed, waitForPid, lock, logFile, openCommand = 'open', notifyCommand = null }) => {
  const app = quote(installed);
  const fresh = quote(`${installed}.new`);
  const previous = quote(`${installed}.previous`);
  const lockDir = quote(lock);
  const executable = quote(`${installed}/Contents/MacOS/${installed.split('/').pop().replace(/\.app$/, '')}`);
  const seeLog = ` Details: ${logFile}`;
  const notify = (message) => {
    if (notifyCommand) return `${notifyCommand} ${quote(message)}`;
    const line = JSON.stringify({ title: 'Rebuild desktop app', body: message });
    const viaApp = `printf '%s\\n' ${quote(line)} | ${quote(`${installed}/${NOTIFIER}`)} --post >/dev/null 2>&1`;
    const viaScript = `osascript -e ${quote(`display notification ${JSON.stringify(message)} with title "Rebuild desktop app"`)} >/dev/null 2>&1`;
    return `{ ${viaApp} || ${viaScript}; }`;
  };
  const failBeforeQuit = (message) => `{ say ${quote(message)}; ${notify(message)}; exit 1; }`;
  const failAfterQuit = (message) => `{ say ${quote(message)}; reopen; ${notify(`${message}${seeLog}`)}; exit 1; }`;
  const restore = `rm -rf ${app}; if [ -d ${previous} ]; then mv ${previous} ${app}; fi`;
  return [
    `say() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }`,
    `reopen() { if [ -d ${app} ]; then ${openCommand} ${app} || say 'could not reopen the installed app'; fi; }`,
    `say 'install started: ${built.replaceAll("'", '')}'`,
    `while kill -0 ${waitForPid} 2>/dev/null; do sleep 0.2; done`,
    `take_lock() {
  if mkdir ${lockDir} 2>/dev/null; then echo $$ > ${quote(`${lock}/pid`)}; return 0; fi
  owner=$(cat ${quote(`${lock}/pid`)} 2>/dev/null)
  if [ -n "$owner" ] && kill -0 "$owner" 2>/dev/null; then return 1; fi
  say "taking a lock left by a helper that is gone (pid \${owner:-unknown})"
  rm -rf ${lockDir} && mkdir ${lockDir} 2>/dev/null && echo $$ > ${quote(`${lock}/pid`)}
}`,
    `take_lock || ${failBeforeQuit('Another Rebuild desktop app is still installing. Wait for it to finish, then run Rebuild desktop app again.')}`,
    `trap ${quote(`rm -rf ${lockDir}`)} EXIT`,
    `if [ -d ${previous} ] && [ ! -e ${app} ]; then say 'an earlier install left no app in place: restoring the previous one'; mv ${previous} ${app} || say 'could not restore the previous app'; fi`,
    `rm -rf ${fresh} ${previous} || say 'could not remove leftovers of an earlier install'`,
    `app_pids() { ps -axo pid=,ppid=,comm= | awk -v exe=${executable} '{ comm[$1] = $3; parent[$1] = $2 } END { for (pid in comm) if (comm[pid] == exe && comm[parent[pid]] != exe) print pid }'; }`,
    `pids=$(app_pids); if [ -n "$pids" ]; then say "asking OpenChamber to quit (pid $pids)"; kill -TERM $pids; fi`,
    `for i in $(seq 1 120); do [ -z "$(app_pids)" ] && break; sleep 1; done`,
    `if [ -n "$(app_pids)" ]; then ${failBeforeQuit(`OpenChamber did not quit within 2 minutes, so the new build was not installed. Quit it, then run Rebuild desktop app again.${seeLog}`)}; fi`,
    `if pgrep -x ShipIt >/dev/null; then ${failBeforeQuit(`An OpenChamber update is installing, so the new build was not installed. Run Rebuild desktop app again after it finishes.${seeLog}`)}; fi`,
    `say 'copying the new build'`,
    `ditto ${quote(built)} ${fresh} || ${failAfterQuit('Copying the new build failed; the installed app is unchanged and open again.')}`,
    `if [ -e ${app} ]; then mv ${app} ${previous} || ${failAfterQuit('Could not move the installed app aside; it is unchanged and open again.')}; fi`,
    `mv ${fresh} ${app} || { ${restore}; ${failAfterQuit('Installing the new build failed; the previous app is back and open again.')}; }`,
    `${openCommand} ${app} || { ${restore}; ${failAfterQuit('The new build did not open; the previous app is back and open again.')}; }`,
    `if ! rm -rf ${previous}; then say 'could not remove the previous app'; ${notify(`The new build is installed, but the previous copy is still at ${installed}.previous. Delete it when convenient.`)}; fi`,
    `say 'installed and opened'`,
  ].join('\n');
};
