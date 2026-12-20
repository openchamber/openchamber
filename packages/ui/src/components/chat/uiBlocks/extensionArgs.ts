import { z } from 'zod';
import type { BlockValue, ExtensionBlock } from './catalog';

const textArg = z.string();

export function extensionArgs(block: ExtensionBlock, props: Record<string, BlockValue>): Record<string, string> {
  return Object.fromEntries(Object.entries(props).flatMap<[string, string]>(([name, value]) => {
    if (!block.args.includes(name)) return [];
    const text = textArg.safeParse(value);
    if (text.success) return [[name, text.data]];
    if (value !== undefined && block.jsonArgs?.includes(name)) return [[name, JSON.stringify(value)]];
    return [];
  }));
}
