export const endProcess = (code: number, signal: string) => {
  if (process.platform !== 'win32' && (signal === 'SIGINT' || signal === 'SIGTERM')) {
    process.emit('exit', code);
    process.removeAllListeners(signal);
    process.kill(process.pid, signal);
  }
  process.exit(code);
};
