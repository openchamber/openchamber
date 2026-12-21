import type { Properties } from 'hast';
import { z } from 'zod';

const stringProperty = z.string();

export function hastString(property: Properties[string]): string | undefined {
  const parsed = stringProperty.safeParse(property);
  return parsed.success ? parsed.data : undefined;
}
