import { isProviderString } from './mappers.js';

interface MutationFailure {
  response?: unknown; status?: unknown; code?: unknown; message?: unknown; errors?: unknown; data?: unknown;
  current?: unknown; name?: unknown;
}
const hasFailureFields = (value: unknown): value is MutationFailure => value != null;
export const failureFields = (cause: unknown) => hasFailureFields(cause) ? cause : undefined;
export const statusOf = (cause: unknown) => {
  const error = failureFields(cause);
  return failureFields(error?.response)?.status ?? error?.status;
};
const isArray = (value: unknown): value is unknown[] => Array.isArray(value);

export const mutationError = (message: string, code = 'INVALID_SOURCE_CONTROL_MUTATION_CONTEXT', status = 400) => Object.assign(new Error(message), { code, status });

export const providerRejection = (cause: unknown) => {
  const status = statusOf(cause);
  if (status !== 403 && status !== 404 && status !== 405 && status !== 409 && status !== 422) return cause;
  const data = failureFields(failureFields(failureFields(cause)?.response)?.data);
  const first = isArray(data?.errors) ? data.errors[0] : undefined;
  const detail = [first, failureFields(first)?.message, data?.message].find((value): value is string => isProviderString(value) && Boolean(value.trim()));
  return mutationError(detail ?? 'GitHub refused the change', 'SOURCE_CONTROL_MUTATION_REJECTED', status);
};

// external: https://docs.github.com/en/graphql/overview/resource-limitations GraphQL can report a refused write in errors with HTTP 200.
export const graphqlRejection = (cause: unknown) => {
  const errors = failureFields(cause)?.errors;
  const matching = isArray(errors) ? errors.find((entry) => isProviderString(failureFields(entry)?.message)) : undefined;
  const message = failureFields(matching)?.message;
  return isProviderString(message) && message ? mutationError(message, 'SOURCE_CONTROL_MUTATION_REJECTED', 422) : providerRejection(cause);
};
