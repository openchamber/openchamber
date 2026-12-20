import type { RequestHandler } from '../shared/http-contracts.js';
import { OPENCODE_CONFIG_DIR } from './config-files.js';

export const isSettingsSdkRoute = (pathname: string) =>
  /^\/api\/(?:agent|command|skill|plugin|provider(?:\/[^/]+)?|config|mcp|experimental\/mcp\/[^/]+\/(?:connect|disconnect)|websearch\/provider|model(?:\/default)?|integration(?:\/[^/]+(?:\/connect\/.*)?)?|credential\/[^/]+(?:\/activate)?|openchamber\/settings\/(?:config-view|catalog\/(?:provider(?:\/[^/]+)?|model(?:\/default)?)))\/?$/.test(pathname);

export const applySettingsSdkScope: RequestHandler = (req, _res, next) => {
  if ((req.query.machineOnly === '1' || req.headers['x-openchamber-settings-global'] === '1') && isSettingsSdkRoute(req.path)) {
    req.headers['x-opencode-directory'] = encodeURIComponent(OPENCODE_CONFIG_DIR);
    req.headers['x-opencode-directory-encoding'] = 'uri';
  }
  next();
};
