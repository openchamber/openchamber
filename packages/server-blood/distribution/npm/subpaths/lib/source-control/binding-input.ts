import { isSourceControlObject, isSourceControlString } from './input-guards.js';

export function readContextError(code: string, message: string, status: number) {
  return Object.assign(new Error(message), { code, status });
}
export const mutationContextError = (message: string) =>
  readContextError('INVALID_SOURCE_CONTROL_MUTATION_CONTEXT', message, 400);
export const bindingInputError = (message: string) =>
  readContextError('INVALID_SOURCE_CONTROL_BINDING', message, 400);

export function requiredString(value: unknown, name: string, makeError = bindingInputError) {
  if (!isSourceControlString(value) || !value.trim()) throw makeError(`${name} is required`);
  return value.trim();
}
export function isOneOf<T extends string>(choices: readonly T[], value: unknown): value is T {
  return choices.some(choice => choice === value);
}
export function assertRequiredString(value: unknown, name: string): asserts value is string {
  requiredString(value, name);
}
export function assertExactStrings<T extends object, K extends keyof T & string>(
  fields: T, keys: readonly K[],
): asserts fields is T & Readonly<Record<K, string>> {
  for (const key of keys) {
    const text = requiredString(fields[key], key);
    if (text !== fields[key]) throw bindingInputError(`${key} is invalid`);
  }
}
type BindingInput = typeof import('../../../contracts/lib/source-control/binding-input.js');
export const assertMutationContextObject: BindingInput['assertMutationContextObject'] = value => {
  if (!isSourceControlObject(value)) throw mutationContextError('Source control read context is required');
};
