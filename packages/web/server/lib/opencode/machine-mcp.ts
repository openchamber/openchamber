import { isJsonObject, isString } from '../event-stream/guards.js';
import type { OpenCodeConfigLayer } from './config-files.js';
import type { McpEntity } from './config-v2-contracts.js';

export function publicMachineMcp(entry: McpEntity & { name: string; scope: string }) {
  const { name, type, scope, disabled, protocol, timeout, codemode, pool } = entry;
  return { name, type, scope, disabled, protocol, timeout, codemode, pool, oauth: entry.oauth === false ? false : undefined };
}

export function machineMcpUpdate(existing: McpEntity, input: OpenCodeConfigLayer): OpenCodeConfigLayer {
  const { command, url, environment, headers, oauth, cwd, type, ...settings } = input;
  if (type && type !== existing.type) throw new Error('Create a new MCP server to change its type.');
  const next = { ...settings };
  if (Array.isArray(command) && command.length) next.command = command;
  if (isString(url) && url.length) next.url = url;
  if (isString(cwd) && cwd.length) next.cwd = cwd;
  if (isJsonObject(environment)) next.environment = { ...existing.environment, ...environment };
  if (isJsonObject(headers)) next.headers = { ...existing.headers, ...headers };
  if (isJsonObject(oauth) && Object.keys(oauth).length) {
    next.oauth = { ...(existing.oauth || {}), ...oauth };
  }
  if ((next.url || next.command || next.cwd || next.oauth) &&
      (existing.oauth && existing.oauth.client_secret || existing.headers || existing.environment)) {
    throw new Error('Create a new MCP server to change its destination without reusing stored credentials.');
  }
  return next;
}
