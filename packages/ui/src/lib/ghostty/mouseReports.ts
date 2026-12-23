export function sendMouseReports(target: { onData(data: string): void }, data: string, repeats: number): void {
  if (repeats === 1) {
    target.onData(data);
    return;
  }
  const reportsPerFrame = Math.max(1, Math.floor(8192 / data.length));
  for (let remaining = repeats; remaining > 0; remaining -= reportsPerFrame) {
    target.onData(data.repeat(Math.min(remaining, reportsPerFrame)));
  }
}
