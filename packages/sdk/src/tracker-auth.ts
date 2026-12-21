export type TrackerTokenAuth = {
  header: 'authorization' | 'private-token';
  scheme: 'bearer' | 'token' | 'basic' | 'none';
  username?: boolean;
  scopes?: string[];
  createPath?: string;
};

export type TrackerOAuth = {
  authorizeUrl: string;
  tokenUrl: string;
  scopes?: string[];
};

export type TrackerAuth = { token?: TrackerTokenAuth; oauth?: TrackerOAuth; login?: { kind: 'service'; hint: string } };
