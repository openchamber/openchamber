const quote = (value) => `'${String(value).replaceAll("'", "'\\''")}'`;

const NOTIFIER = 'Contents/Helpers/OpenChamber Notifications.app/Contents/MacOS/OpenChamber Notifications';
const TAKE_LOCK = `perl -MFcntl=:flock -e 'open(my $lock, ">&=", 9) or exit 2; flock($lock, LOCK_EX | LOCK_NB) or exit 1'`;

export const installElectronScript = ({ built, installed, waitForPid, lock, logFile, stateFile, openCommand = 'open', notifyCommand = null }) => {
  const app = quote(installed);
  const fresh = quote(`${installed}.new`);
  const previous = quote(`${installed}.previous`);
  const discard = `${quote(`${installed}.discard-`)}$$`;
  const state = quote(stateFile);
  const executableIn = (bundle) => quote(`${bundle}/Contents/MacOS/${installed.split('/').pop().replace(/\.app$/, '')}`);
  const executable = executableIn(installed);
  const seeLog = ` Details: ${logFile}`;
  const notify = (message) => {
    if (notifyCommand) return `${notifyCommand} ${quote(message)}`;
    const line = JSON.stringify({ title: 'Rebuild desktop app', body: message });
    const viaApp = `printf '%s\\n' ${quote(line)} | ${quote(`${installed}/${NOTIFIER}`)} --post`;
    const viaScript = `osascript -e ${quote(`display notification ${JSON.stringify(message)} with title "Rebuild desktop app"`)}`;
    return `{ { ${viaApp} || ${viaScript}; } 9>&- >/dev/null 2>&1 & }`;
  };
  const failBeforeQuit = (message) => `{ say ${quote(message)}; ${notify(message)}; exit 1; }`;
  const failAfterQuit = (message) => `{ say ${quote(message)}; reopen; ${notify(`${message}${seeLog}`)}; exit 1; }`;
  const putBack = (what) => `if [ ! -d ${previous} ]; then if rm -rf ${app}; then ${failAfterQuit(`${what}, and there was no earlier app to put back, so OpenChamber is not installed. Fix the build, then run Rebuild desktop app again.`)}; else ${failBeforeQuit(`${what}, there was no earlier app to put back, and the new build could not be removed from ${installed}. Delete it, then run Rebuild desktop app again.${seeLog}`)}; fi; elif restore; then ${failAfterQuit(`${what}; the previous app is back and open again.`)}; else ${failAfterQuit(`${what}, and the previous app could not be put back: it is at ${installed}.previous.`)}; fi`;
  return [
    `say() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }`,
    `record() { printf '%s\\n' "$1" > ${quote(`${stateFile}.tmp`)} && mv -f ${quote(`${stateFile}.tmp`)} ${state} && [ "$(cat ${state} 2>/dev/null)" = "$1" ]; }`,
    `reopen() { if [ -d ${app}/Contents ]; then ${openCommand} ${app} 9>&- || say 'could not reopen the installed app'; fi; }`,
    `restore() { [ -x ${executableIn(`${installed}.previous`)} ] || return 1; rm -rf ${app} && mv ${previous} ${app} && [ -x ${executableIn(installed)} ] && record idle; }`,
    `say 'install started: ${built.replaceAll("'", '')}'`,
    `while kill -0 ${waitForPid} 2>/dev/null; do sleep 0.2; done`,
    `exec 9>>${quote(lock)}`,
    `${TAKE_LOCK} || ${failBeforeQuit('Another Rebuild desktop app is still installing. Wait for it to finish, then run Rebuild desktop app again.')}`,
    `app_pids() { ps -axo pid=,ppid=,comm= | awk -v exe=${executable} '{ comm[$1] = $3; parent[$1] = $2 } END { for (pid in comm) if (comm[pid] == exe && comm[parent[pid]] != exe) print pid }'; }`,
    `pids=$(app_pids); if [ -n "$pids" ]; then say "asking OpenChamber to quit (pid $pids)"; kill -TERM $pids; fi`,
    `for i in $(seq 1 120); do [ -z "$(app_pids)" ] && break; sleep 1; done`,
    `if [ -n "$(app_pids)" ]; then ${failBeforeQuit(`OpenChamber did not quit within 2 minutes, so the new build was not installed. Quit it, then run Rebuild desktop app again.${seeLog}`)}; fi`,
    `if pgrep -x ShipIt >/dev/null; then ${failBeforeQuit(`An OpenChamber update is installing, so the new build was not installed. Run Rebuild desktop app again after it finishes.${seeLog}`)}; fi`,
    `last=$(cat ${state} 2>/dev/null)`,
    `if { [ "$last" != done ] && [ "$last" != idle ] || [ ! -e ${app} ]; } && [ -x ${executableIn(`${installed}.previous`)} ]; then say 'an earlier install stopped before the new app opened: putting the previous app back'; restore || ${failAfterQuit(`An earlier install left OpenChamber at ${installed}.previous and it could not be moved back. Move it back to ${installed}, then run Rebuild desktop app again.`)}; elif [ -e ${previous} ]; then say 'removing the copy an earlier install left'; mv ${previous} ${discard} || ${failAfterQuit(`A copy of OpenChamber an earlier install left at ${installed}.previous could not be removed. Delete it, then run Rebuild desktop app again.`)}; fi`,
    `record idle || ${failAfterQuit(`Could not write ${stateFile}, which keeps a failed install recoverable. Check that folder, then run Rebuild desktop app again.`)}`,
    `rm -rf ${fresh} ${quote(installed)}.discard-*`,
    `if [ -e ${fresh} ]; then ${failAfterQuit(`A leftover of an earlier install could not be removed (${installed}.new). Remove it, then run Rebuild desktop app again.`)}; fi`,
    `say 'copying the new build'`,
    `ditto ${quote(built)} ${fresh} || { rm -rf ${fresh}; ${failAfterQuit('Copying the new build failed; the installed app is unchanged and open again.')}; }`,
    `record swapping || ${failAfterQuit(`Could not write ${stateFile}, which keeps a failed install recoverable. Check that folder, then run Rebuild desktop app again.`)}`,
    `if [ -e ${app} ]; then mv ${app} ${previous} || ${failAfterQuit('Could not move the installed app aside; it is unchanged and open again.')}; fi`,
    `mv ${fresh} ${app} || { ${putBack('Installing the new build failed')}; }`,
    `${openCommand} ${app} 9>&- || { ${putBack('The new build did not open')}; }`,
    `if ! record done; then say 'could not record the finished install; the previous app stays as .previous'; elif [ -e ${previous} ] && ! { mv ${previous} ${discard} && rm -rf ${discard}; }; then say 'could not remove the previous app'; ${notify(`The new build is installed, but a copy of the previous app is still next to it in ${installed.split('/').slice(0, -1).join('/')}. Delete it when convenient.`)}; fi`,
    `say 'installed and opened'`,
  ].join('\n');
};
