export function descriptor<const T extends object>(value: T): Readonly<T> {
  for (const child of Object.values(value)) {
    if (child && typeof child === 'object' && !(child instanceof RegExp) && !Object.isFrozen(child)) {
      descriptor(child);
    }
  }
  return Object.freeze(value);
}
