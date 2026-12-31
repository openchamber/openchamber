import * as os from 'os';
import * as path from 'path';

import {
  createOpenCodeTrust,
  OPENCODE_TRUST_REQUIRED,
  type OpenCodeTrust,
  type OpenCodeTrustAnswer,
  type OpenCodeTrustRefusal,
} from '../../host-shared/lib/opencode-trust/index.js';
import type { ProjectStartCommandSource } from '../../host-shared/lib/opencode/project-start-command.js';
import { getOpenChamberDataDir } from './openchamberSessionState';

export const openCodeTrust = createOpenCodeTrust({
  storePath: path.join(getOpenChamberDataDir(), 'opencode-trust.json'),
  ownFolderRoots: [path.join(os.homedir(), '.config', 'openchamber', 'chats')],
});

export type OpenCodeTrustGuard = Pick<OpenCodeTrust, 'refusalFor'>;

export class OpenCodeTrustRefusedError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly directory: string | undefined;

  constructor(message: string, options: { status: number; code?: string; directory?: string }) {
    super(message);
    this.name = 'OpenCodeTrustRefusedError';
    this.status = options.status;
    this.code = options.code;
    this.directory = options.directory;
  }
}

const isTrustRefusalBody = (body: OpenCodeTrustAnswer['body']): body is OpenCodeTrustRefusal => 'error' in body;

const refusalErrorFromAnswer = (answer: OpenCodeTrustAnswer): OpenCodeTrustRefusedError => {
  if (isTrustRefusalBody(answer.body)) {
    return new OpenCodeTrustRefusedError(answer.body.error, {
      status: answer.status,
      code: answer.body.code,
      directory: answer.body.directory,
    });
  }
  return new OpenCodeTrustRefusedError('OpenCode is paused for this folder until you trust its configuration', {
    status: answer.status,
    code: OPENCODE_TRUST_REQUIRED,
    directory: answer.body.directory,
  });
};

export const checkOpenCodeDirectoryTrust = async (
  directory: string | undefined,
  options: {
    method?: string;
    path?: string;
    trust?: OpenCodeTrustGuard;
  } = {},
): Promise<OpenCodeTrustAnswer | null> => {
  if (!directory) return null;
  const trust = options.trust ?? openCodeTrust;
  return trust.refusalFor({
    method: options.method ?? 'GET',
    path: options.path ?? '/api/location',
    headers: {
      'x-opencode-directory': encodeURIComponent(directory),
      'x-opencode-directory-encoding': 'uri',
    },
  });
};

export const assertOpenCodeDirectoryTrusted = async (
  directory: string | undefined,
  options: {
    method?: string;
    path?: string;
    trust?: OpenCodeTrustGuard;
  } = {},
): Promise<void> => {
  const refusal = await checkOpenCodeDirectoryTrust(directory, options);
  if (refusal) {
    throw refusalErrorFromAnswer(refusal);
  }
};

type OpenCodeTrustReviewOffer = {
  show: (message: string, ...actions: string[]) => PromiseLike<string | undefined>;
  review: (directory: string) => void | Promise<void>;
  message: string;
  reviewLabel: string;
};

export const offerOpenCodeTrustReview = (directory: string | undefined, offer: OpenCodeTrustReviewOffer): void => {
  if (!directory) {
    void offer.show(offer.message);
    return;
  }
  void Promise.resolve(offer.show(offer.message, offer.reviewLabel)).then((picked) => {
    if (picked === offer.reviewLabel) return offer.review(directory);
  }).catch((error: Error) => {
    console.warn('[opencode-trust] Could not open the folder trust review:', error.message);
  });
};

export const createTrustReviewDelivery = (send: (directory: string) => void) => {
  let webviewReady = false;
  let waitingDirectory: string | undefined;
  const deliver = (): void => {
    if (!webviewReady || waitingDirectory === undefined) return;
    const directory = waitingDirectory;
    waitingDirectory = undefined;
    send(directory);
  };
  return {
    request: (directory: string): void => {
      waitingDirectory = directory;
      deliver();
    },
    webviewReady: (): void => {
      webviewReady = true;
      deliver();
    },
    webviewOpening: (): void => {
      webviewReady = false;
    },
    webviewClosed: (): void => {
      webviewReady = false;
      waitingDirectory = undefined;
    },
  };
};

export const guardProjectStartCommandSource = (
  source: ProjectStartCommandSource,
  trust: OpenCodeTrustGuard = openCodeTrust,
): ProjectStartCommandSource => ({
  read: async (directory) => {
    await assertOpenCodeDirectoryTrusted(directory, { path: '/api/location', trust });
    return source.read(directory);
  },
});
