export type QuickPushModelJson =
  | null
  | boolean
  | number
  | string
  | QuickPushModelJson[]
  | QuickPushModelJsonObject;

export interface QuickPushModelJsonObject {
  [key: string]: QuickPushModelJson | undefined;
}

export const isModelObject = (value: QuickPushModelJson | undefined): value is QuickPushModelJsonObject => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);

export const isModelArray = (value: QuickPushModelJson | undefined): value is QuickPushModelJson[] => (
  Array.isArray(value)
);

export const isModelString = (value: QuickPushModelJson | undefined): value is string => (
  typeof value === 'string'
);

export const parseModelJson = (text: string): QuickPushModelJson => {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const withoutFence = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(withoutFence);
  } catch {
    const start = withoutFence.indexOf('{');
    if (start === -1) return null;
    for (let end = withoutFence.lastIndexOf('}'); end > start; end = withoutFence.lastIndexOf('}', end - 1)) {
      try {
        return JSON.parse(withoutFence.slice(start, end + 1));
      } catch {
        continue;
      }
    }
    return null;
  }
};
