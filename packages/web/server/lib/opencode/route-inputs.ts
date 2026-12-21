interface RouteInputFields {
  version?: unknown;
  error?: unknown;
  disabled?: unknown;
  providerID?: unknown;
  providerId?: unknown;
  config?: unknown;
  scope?: unknown;
  hasCredential?: unknown;
  selection?: unknown;
  enabled?: unknown;
  content?: unknown;
  expectedContent?: unknown;
}

const hasRouteInputFields = (value: unknown): value is RouteInputFields => value != null;
export const routeInputFields = <Value>(value: Value) => hasRouteInputFields(value) ? value : undefined;
export const isConfigObject = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));

interface RouteErrorFields {
  message?: unknown;
  stack?: unknown;
  statusCode?: unknown;
  code?: unknown;
}

const hasRouteErrorFields = (value: unknown): value is RouteErrorFields => value != null;
export const optionalErrorFields = <Value>(value: Value) => hasRouteErrorFields(value) ? value : undefined;
export const errorFields = <Value>(value: Value, property: 'message' | 'stack' = 'message') => {
  if (hasRouteErrorFields(value)) return value;
  throw new TypeError(`Cannot read properties of ${value} (reading '${property}')`);
};
