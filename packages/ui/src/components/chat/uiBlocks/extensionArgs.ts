import type { BlockValue, ExtensionBlock } from './catalog';

export function extensionArgs(block: ExtensionBlock, props: Record<string, BlockValue>): Record<string, string> {
  return Object.fromEntries(Object.entries(props).flatMap<[string, string]>(([name, value]) => {
    if (!block.args.includes(name)) return [];
    if (typeof value === 'string') return [[name, value]];
    if (value !== undefined && block.jsonArgs?.includes(name)) return [[name, JSON.stringify(value)]];
    return [];
  }));
}
