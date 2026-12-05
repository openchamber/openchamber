export type AccountCoreErrorCode =
  | 'unsupported-format'
  | 'bad-ciphertext'
  | 'bad-signature'
  | 'invalid-input'
  | 'invalid-head'
  | 'fork-detected'
  | 'key-commit-mismatch'
  | 'payload-mismatch'
  | 'oid-mismatch'
  | 'stale-object'
  | 'equivocation'
  | 'not-in-cutover'
  | 'bad-code'
  | 'bad-checksum'
  | 'too-large';

export class AccountCoreError extends Error {
  readonly code: AccountCoreErrorCode;

  constructor(code: AccountCoreErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'AccountCoreError';
    this.code = code;
  }
}

export const fail = (code: AccountCoreErrorCode, message: string, cause?: Error): never => {
  throw new AccountCoreError(code, message, cause ? { cause } : undefined);
};

export const isAccountCoreError = (error: Error | null | undefined): error is AccountCoreError =>
  error instanceof AccountCoreError;
