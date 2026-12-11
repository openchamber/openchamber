export interface PermissionRule {
  action: string;
  resource: string;
  effect: 'allow' | 'deny' | 'ask';
}

// external: https://github.com/anomalyco/opencode/blob/v2.4.6/packages/core/src/util/wildcard.ts How OpenCode matches a rule's pattern.
export const actionMatches = (action: string, pattern: string) => {
  let source = pattern.replaceAll('\\', '/').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  if (source.endsWith(' .*')) source = `${source.slice(0, -3)}( .*)?`;
  return new RegExp(`^${source}$`, process.platform === 'win32' ? 'si' : 's').test(action.replaceAll('\\', '/'));
};

const coversEveryResource = (pattern: string) => /^\*+(?: \*)?$/.test(pattern);

// external: https://github.com/anomalyco/opencode/blob/v2.4.6/packages/core/src/permission/policy.ts isActionDenied: OpenCode does not offer a tool whose action the rules deny for every resource; the last matching rule wins.
export const isActionDenied = (rules: readonly PermissionRule[], action: string) => {
  let reachable = new Set<PermissionRule['effect']>(['ask']);
  for (const rule of rules) {
    if (!actionMatches(action, rule.action)) continue;
    if (coversEveryResource(rule.resource)) reachable = new Set();
    reachable.add(rule.effect);
  }
  return reachable.size === 1 && reachable.has('deny');
};
