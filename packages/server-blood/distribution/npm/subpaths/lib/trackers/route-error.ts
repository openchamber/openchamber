export class TrackerRouteError<Code = unknown> extends Error {
  constructor(public status: number, public code: Code, message: string | undefined) {
    super(message);
    this.name = 'TrackerRouteError';
  }
}
export const routeError = <Code>(status: number, code: Code, message: string | undefined) => new TrackerRouteError(status, code, message);
