import { isElementNode, isReactiveAssign, type ASTNode, type ElementNode } from '@openuidev/lang-core';
import { z } from 'zod';
import { isRecord } from '@/lib/utils';

import type { ExtensionBlocks } from './catalog';

type ElementProp = ElementNode['props'][string];

const astKind = z.enum([
  'Comp', 'Ref', 'StateRef', 'RuntimeRef', 'BinOp', 'UnaryOp', 'Ternary', 'Member', 'Index',
  'Assign', 'Str', 'Num', 'Bool', 'Null', 'Arr', 'Obj', 'Ph',
] satisfies ASTNode['k'][]);

function isDynamic(value: ElementProp, stepsAreData: boolean): boolean {
  if (!isRecord(value)) return false;
  if (astKind.safeParse(value.k).success) return true;
  if (Array.isArray(value)) return value.some((item) => isDynamic(item, stepsAreData));
  if (isElementNode(value)) return stepsAreData || (value.hasDynamicProps ?? Object.values(value.props).some((prop) => isDynamic(prop, false)));
  if (stepsAreData ? isReactiveAssign(value) : 'steps' in value && Array.isArray(value.steps)) return true;
  return Object.values(value).some((item) => isDynamic(item, stepsAreData));
}

export function protectLiteralExtensionArgs(root: ElementNode, extensions: ExtensionBlocks): ElementNode {
  if (!root.hasDynamicProps || !extensions.size) return root;
  const jsonArgs = extensions.get(root.typeName)?.jsonArgs;
  const props = Object.fromEntries(Object.entries(root.props).map(([name, value]) => [
    name,
    jsonArgs?.includes(name) && isDynamic(value, false) && !isDynamic(value, true)
      ? JSON.stringify(value)
      : protectChildren(value, extensions),
  ]));
  if (Object.entries(props).every(([name, value]) => value === root.props[name])) return root;
  return { ...root, props, hasDynamicProps: Object.values(props).some((value) => isDynamic(value, false)) };
}

function protectChildren(value: ElementProp, extensions: ExtensionBlocks): ElementProp {
  if (isElementNode(value)) return protectLiteralExtensionArgs(value, extensions);
  if (!Array.isArray(value)) return value;
  const items = value.map((item) => protectChildren(item, extensions));
  return items.every((item, index) => item === value[index]) ? value : items;
}
