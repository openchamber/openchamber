export class Unsupported extends Error {
  constructor(what: string) {
    super(`unsupported in the shared-ts runner: ${what}`);
    this.name = "Unsupported";
  }
}

export class AssertionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AssertionError";
  }
}
