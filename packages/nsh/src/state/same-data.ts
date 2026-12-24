const isPlain = <T,>(value: T): boolean => Object.getPrototypeOf(value) === Object.prototype;

const sameList = <T,>(one: readonly T[], other: readonly T[]): boolean => (
  one.length === other.length && one.every((value, index) => sameData(value, other[index]))
);

export function sameData<T>(one: T, other: T): boolean {
  if (Object.is(one, other)) return true;
  if (!(one instanceof Object) || !(other instanceof Object)) return false;
  if (Array.isArray(one)) return Array.isArray(other) && sameList(one, other);
  if (one instanceof Map) return other instanceof Map && one.size === other.size && sameList([...one], [...other]);
  if (one instanceof Set) return other instanceof Set && one.size === other.size && sameList([...one], [...other]);
  if (Array.isArray(other) || !isPlain(one) || !isPlain(other)) return false;
  return sameList(Object.entries(one), Object.entries(other));
}
