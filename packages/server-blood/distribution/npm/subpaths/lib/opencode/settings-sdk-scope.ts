import { binding } from '../../native.js';
import { OPENCODE_CONFIG_DIR } from './config-files.js';
import type * as API from '../../../contracts/lib/opencode/settings-sdk-scope.js';

const settings = /^\/api\/(?:agent|command|skill|plugin|provider(?:\/[^/]+)?|config|mcp|experimental\/mcp\/[^/]+\/(?:connect|disconnect)|websearch\/provider|model(?:\/default)?|integration(?:\/[^/]+(?:\/connect\/.*)?)?|credential\/[^/]+(?:\/activate)?|openchamber\/settings\/(?:config-view|catalog\/(?:provider(?:\/[^/]+)?|model(?:\/default)?)))\/?$/;
const globalScope = binding<(req: Parameters<typeof API.applySettingsSdkScope>[0], routes: RegExp) => boolean>('core.catalogScope');
export const isSettingsSdkRoute: typeof API.isSettingsSdkRoute = path => settings.test(path);
export const applySettingsSdkScope: typeof API.applySettingsSdkScope = (req, _res, next) => {
  if (globalScope(req, settings)) {
    req.headers['x-opencode-directory'] = encodeURIComponent(OPENCODE_CONFIG_DIR);
    req.headers['x-opencode-directory-encoding'] = 'uri';
  }
  next();
};
