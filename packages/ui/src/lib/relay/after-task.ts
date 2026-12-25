const waiting: Array<() => void> = [];
let port: MessagePort | null = null;

const wakePort = (): MessagePort => {
  if (port) return port;
  const channel = new MessageChannel();
  channel.port1.onmessage = () => waiting.shift()?.();
  port = channel.port2;
  return port;
};

export const runAfterTask = (run: () => void): void => {
  waiting.push(run);
  wakePort().postMessage(null);
};
