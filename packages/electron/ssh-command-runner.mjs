import fs from 'node:fs';

const SSH_STOP_COMMAND_TIMEOUT_MS = 5_000;
const SSH_CONTROL_MASTER_EXIT_TIMEOUT_MS = 5_000;
const SSH_CONTROL_MASTER_EXIT_MIN_MS = 500;
export const SSH_SHUTDOWN_REMOTE_BUDGET_MS = 10_000;

export const sshShutdownLimits = (deadlineAt) => {
  const remaining = (cap, floor) => (deadlineAt === undefined ? undefined : Math.min(cap, Math.max(floor, deadlineAt - Date.now())));
  return {
    remoteStop: () => remaining(SSH_STOP_COMMAND_TIMEOUT_MS, 0),
    masterExit: () => remaining(SSH_CONTROL_MASTER_EXIT_TIMEOUT_MS, SSH_CONTROL_MASTER_EXIT_MIN_MS),
  };
};

export const sshSessionChildren = (session, auth) => new Set([
  session.mainForward,
  session.master,
  ...session.extraForwards.map((entry) => entry.child),
  ...(auth?.children || []),
].filter(Boolean));

export const tearDownSshLocally = (manager) => {
  for (const id of [...manager.connecting.keys()]) manager.connecting.cancel(id);
  for (const session of [...manager.sessions.values(), ...manager.disconnecting]) {
    for (const child of sshSessionChildren(session, manager.sshAuth.get(session.parsed))) {
      try {
        child.kill('SIGKILL');
      } catch {
      }
    }
    void manager.stopControlMasterBestEffort(session.parsed, session.controlPath);
    for (const filePath of session.askpassCleanupPaths) {
      try {
        fs.rmSync(filePath, { force: true });
      } catch {
      }
    }
  }
};

export const runBoundedSshOutput = ({
  spawnChild,
  getErrorDetail,
  sanitizeStderr,
  maxCaptureChars,
  timeoutMs,
  onTimeout,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
}) => new Promise((resolve, reject) => {
  const child = spawnChild();
  let stdout = '';
  let stderr = '';
  let settled = false;
  let timer = null;

  const cleanup = () => {
    if (timer !== null) {
      clearTimeoutFn(timer);
      timer = null;
    }
    child.stdout?.removeListener?.('data', onStdout);
    child.stderr?.removeListener?.('data', onStderr);
    child.removeListener?.('error', onError);
    child.removeListener?.('close', onClose);
  };

  const onStdout = (chunk) => {
    stdout += chunk.toString();
  };

  const onStderr = (chunk) => {
    stderr = `${stderr}${chunk.toString()}`.slice(-maxCaptureChars);
  };

  const onError = () => {
    if (settled) return;
    settled = true;
    cleanup();
    reject(new Error(getErrorDetail(child)));
  };

  const onClose = (code) => {
    if (settled) return;
    settled = true;
    cleanup();
    resolve({
      code: Number.isInteger(code) ? code : -1,
      stdout,
      stderr: sanitizeStderr(stderr),
    });
  };

  child.stdout?.on('data', onStdout);
  child.stderr?.on('data', onStderr);
  child.on('error', onError);
  child.on('close', onClose);

  if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
    timer = setTimeoutFn(() => {
      if (settled) return;
      settled = true;
      cleanup();
      onTimeout?.(child);
      try {
        child.kill('SIGKILL');
      } catch {
      }
      child.stdout?.once?.('error', () => {});
      child.stderr?.once?.('error', () => {});
      child.stdout?.destroy?.();
      child.stderr?.destroy?.();
      resolve({
        code: -1,
        stdout,
        stderr: sanitizeStderr(stderr || 'SSH command timed out'),
      });
    }, timeoutMs);
    timer?.unref?.();
  }
});
