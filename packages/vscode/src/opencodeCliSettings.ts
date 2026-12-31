import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { readEnterprisePolicy } from '../../host-shared/lib/enterprise-mode.js';
import { isRetiredBundledCliSetting } from '../../host-shared/lib/opencode/bundled-opencode-server.js';
import { parseJsonFileText } from '../../host-shared/lib/shared/json-values.js';
import { readMachineSetting } from './machine-settings';
import { expandTildePath } from './pathUtils';
import { isExecutable, isKnownOpenCodeDesktopAppPath, resolveDetectedOpencodeCliPath } from './opencodeCliDiscovery';

export function readOpenChamberSettings(): Record<string, unknown> {
  const settingsPath = path.join(os.homedir(), '.config', 'openchamber', 'settings.json');
  try {
    const parsed = parseJsonFileText(fs.readFileSync(settingsPath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function stripWrappingQuotes(value: string): string {
  const trimmed = (value || '').trim();
  if (trimmed.length >= 2
    && ((trimmed.startsWith('"') && trimmed.endsWith('"'))
      || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizeConfiguredOpencodeBinary(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = expandTildePath(stripWrappingQuotes(raw));
  if (!trimmed) {
    return null;
  }
  try {
    const stat = fs.statSync(trimmed);
    if (stat.isDirectory()) {
      return path.join(trimmed, process.platform === 'win32' ? 'opencode.exe' : 'opencode');
    }
  } catch {
    // Keep the explicit path so strict startup validation can report it.
  }
  return trimmed;
}

function createConfiguredOpencodeBinaryError(raw: string, normalized: string): Error {
  const messageSuffix = 'OpenChamber needs the standalone opencode CLI. Install it and set openchamber.opencodeBinary to the CLI path, for example ~/.opencode/bin/opencode, or leave the setting empty to use PATH lookup.';
  if (isKnownOpenCodeDesktopAppPath(raw) || isKnownOpenCodeDesktopAppPath(normalized)) {
    const platformName = process.platform === 'win32' ? 'Windows desktop app install' : 'macOS desktop app bundle';
    return new Error(`Configured OpenCode binary points at the ${platformName}, not the CLI: ${normalized}. ${messageSuffix}`);
  }

  try {
    const rawStat = fs.statSync(expandTildePath(stripWrappingQuotes(raw)));
    if (rawStat.isDirectory()) {
      return new Error(`Configured OpenCode binary directory does not contain an executable ${process.platform === 'win32' ? 'opencode.exe' : 'opencode'}: ${raw}. ${messageSuffix}`);
    }
  } catch {
    // The normalized path check below produces the missing-path error.
  }

  try {
    const stat = fs.statSync(normalized);
    if (!stat.isFile()) {
      return new Error(`Configured OpenCode binary is not a file: ${normalized}. ${messageSuffix}`);
    }
    return new Error(`Configured OpenCode binary is not executable: ${normalized}. ${messageSuffix}`);
  } catch {
    return new Error(`Configured OpenCode binary not found: ${normalized}. ${messageSuffix}`);
  }
}

export function readPinnedOpencodeBinary(): { raw: string; binary: string | null } | null {
  const raw = readEnterprisePolicy().opencodeBinary;
  if (!raw) {
    return null;
  }
  const normalized = normalizeConfiguredOpencodeBinary(raw);
  const usable = normalized !== null && isExecutable(normalized) && !isKnownOpenCodeDesktopAppPath(normalized);
  return { raw: normalized || raw, binary: usable ? normalized : null };
}

export function validateConfiguredOpencodeBinaryForManagedStart(): string | null {
  const pinned = readPinnedOpencodeBinary();
  if (pinned) {
    if (pinned.binary) {
      return pinned.binary;
    }
    throw new Error(
      `The OpenCode CLI pinned by your administrator (opencodeBinary in the OpenChamber policy file) is missing or not executable: ${pinned.raw}. `
      + 'Ask your administrator to install the standalone opencode CLI at that path or update the policy.'
    );
  }

  const candidates: string[] = [];
  try {
    const raw = readMachineSetting('opencodeBinary');
    if (raw.trim()) {
      candidates.push(raw.trim());
    }
  } catch {
    // ignore
  }

  try {
    const settings = readOpenChamberSettings();
    const raw = typeof settings.opencodeBinary === 'string' ? settings.opencodeBinary.trim() : '';
    if (raw && !isRetiredBundledCliSetting(raw)) candidates.push(raw);
  } catch {
    // ignore
  }

  const raw = candidates[0];
  if (!raw) {
    return null;
  }

  const normalized = normalizeConfiguredOpencodeBinary(raw);
  if (!normalized) {
    return null;
  }

  if (isExecutable(normalized) && !isKnownOpenCodeDesktopAppPath(normalized)) {
    return normalized;
  }

  throw createConfiguredOpencodeBinaryError(raw, normalized);
}

export function resolveOpencodeCliPath(): string | null {
  const pinned = readPinnedOpencodeBinary();
  if (pinned) {
    return pinned.binary;
  }

  const configured = (() => {
    try {
      return normalizeConfiguredOpencodeBinary(readMachineSetting('opencodeBinary'));
    } catch {
      return null;
    }
  })();

  if (configured && isExecutable(configured) && !isKnownOpenCodeDesktopAppPath(configured)) {
    return configured;
  }

  const sharedFromOpenChamber = (() => {
    try {
      const settings = readOpenChamberSettings();
      const candidate = settings.opencodeBinary;
      if (typeof candidate !== 'string') {
        return null;
      }
      return normalizeConfiguredOpencodeBinary(candidate);
    } catch {
      return null;
    }
  })();

  if (sharedFromOpenChamber && isExecutable(sharedFromOpenChamber) && !isKnownOpenCodeDesktopAppPath(sharedFromOpenChamber)) {
    return sharedFromOpenChamber;
  }

  const explicit = [
    process.env.OPENCODE_BINARY,
    process.env.OPENCODE_PATH,
    process.env.OPENCHAMBER_OPENCODE_PATH,
    process.env.OPENCHAMBER_OPENCODE_BIN,
  ]
    .map((v) => (typeof v === 'string' ? stripWrappingQuotes(v) : ''))
    .filter(Boolean);

  for (const candidate of explicit) {
    if (isExecutable(candidate) && !isKnownOpenCodeDesktopAppPath(candidate)) {
      return candidate;
    }
  }

  return resolveDetectedOpencodeCliPath();
}
