import { serverConnection } from "../app/connection/server-connection";
import { status } from "./desktop-data";

const LOOPBACK_HOST = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i;

export function serverIsThisMachine(): boolean {
  const { host } = serverConnection();
  if (host && host !== "local") return false;
  const server = status().server;
  return Boolean(server) && URL.canParse(server) && LOOPBACK_HOST.test(new URL(server).hostname);
}

export function withLocalReveal<T extends { revealPath?: unknown }>(files: T | undefined): T | undefined {
  return files && !serverIsThisMachine() ? { ...files, revealPath: undefined } : files;
}
