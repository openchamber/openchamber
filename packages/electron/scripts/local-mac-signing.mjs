import { spawnSync } from 'node:child_process';

function signingIdentities() {
  const result = spawnSync('/usr/bin/security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' });
  return result.status === 0 ? result.stdout : '';
}

export function localMacSigningArgs(env, args, identities = signingIdentities) {
  if (env.CI || env.CSC_LINK || env.CSC_NAME || env.CSC_IDENTITY_AUTO_DISCOVERY === 'false'
    || args.some((arg) => /^(?:-c|--config)\.mac\.(?:identity|notarize)(?:=|$)/.test(arg))) {
    return [];
  }

  const certificate = identities().match(/^\s*\d+\)\s+([A-Fa-f0-9]{40})\s+"Apple Development:/m);
  const signing = [`-c.mac.identity=${certificate?.[1] ?? '-'}`, '-c.mac.notarize=false'];
  if (!args.some((arg) => /^(?:-c|--config)\.mac\.timestamp(?:=|$)/.test(arg))) {
    signing.push('-c.mac.timestamp=none');
  }
  return signing;
}
