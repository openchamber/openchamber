export {};
type AuthJson = null | boolean | number | string | AuthJson[] | { [key: string]: AuthJson };

declare global {
  interface ErrorConstructor {
    new(message?: unknown, options?: ErrorOptions): Error;
  }
}

declare module 'node:crypto' {
  interface Hash {
    update(data: Exclude<AuthJson, string>): never;
  }
}
