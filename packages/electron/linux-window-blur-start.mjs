import fs from 'node:fs';
import path from 'node:path';
import { setImmediate as nextLoopTurn } from 'node:timers/promises';
import { linuxTransparencyPreference } from './linux-window-blur.mjs';

const linesBeforeLog = [];
let openLog = null;

export const reportWindowBlur = (level, message, details = {}) => {
  if (openLog) openLog[level](`[window-blur] ${message}`, details);
  else linesBeforeLog.push([level, message, details]);
};

export const installWindowBlurLog = (log) => {
  openLog = log;
  for (const line of linesBeforeLog.splice(0)) reportWindowBlur(...line);
};

const attempt = (action, task) => {
  try {
    task();
    return true;
  } catch (error) {
    reportWindowBlur('warn', `could not ${action}`, { reason: error.message });
    return false;
  }
};

const startRecord = (userData) => {
  const file = path.join(userData, 'window-transparency-start');
  return {
    read: () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null),
    write: (state) => fs.writeFileSync(file, state),
    clear: () => fs.rmSync(file, { force: true }),
  };
};

let turnedOffAfterFailedStart = false;
export const takeWindowTransparencyFailure = () => {
  const failed = turnedOffAfterFailedStart;
  turnedOffAfterFailedStart = false;
  return failed;
};

let recordShown = null;
export const markWindowBlurStarted = () => {
  recordShown?.();
  recordShown = null;
};

let clearRecord = null;
export const clearWindowBlurStart = () => {
  recordShown = null;
  clearRecord?.();
  clearRecord = null;
};

const quitDuringStart = () => {
  clearWindowBlurStart();
  process.exit(0);
};
const quitSignals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const listenForQuit = () => quitSignals.forEach((signal) => process.on(signal, quitDuringStart));
const ignoreQuit = () => quitSignals.forEach((signal) => process.off(signal, quitDuringStart));

export const takeOverQuitSignal = (signal, listener) => {
  process.on(signal, listener);
  process.off(signal, quitDuringStart);
};

export const reclaimQuitSignals = async () => {
  if (!process.listeners('SIGTERM').includes(quitDuringStart)) return;
  await nextLoopTurn();
  ignoreQuit();
  listenForQuit();
};

export const startWindowBlur = async ({ userData, connect }) => {
  const preference = linuxTransparencyPreference(userData);
  const record = startRecord(userData);
  let previous = null;
  attempt('read the start record', () => { previous = record.read(); });

  const lastStartFailed = preference.read() && previous === 'starting';
  if (lastStartFailed) {
    turnedOffAfterFailedStart = true;
    reportWindowBlur('error', 'the last start with window transparency on never showed a window; turning it off');
    attempt('turn the setting off', preference.turnOff);
  } else if (previous === 'shown') {
    reportWindowBlur('warn', 'the app did not quit normally last time, with window transparency on');
  }

  const enabled = !lastStartFailed && preference.read()
    && attempt('record the start', () => record.write('starting'));
  clearRecord = () => attempt('clear the start record', record.clear);
  if (enabled) {
    process.once('exit', clearWindowBlurStart);
    listenForQuit();
  }
  const blur = await connect(enabled);
  if (blur.active) {
    recordShown = () => attempt('record the shown window', () => record.write('shown'));
  } else {
    process.off('exit', clearWindowBlurStart);
    ignoreQuit();
    if (enabled || previous !== null) clearWindowBlurStart();
  }
  return blur;
};
