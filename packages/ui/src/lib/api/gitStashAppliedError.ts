export class GitStashAppliedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GitStashAppliedError';
  }
}
