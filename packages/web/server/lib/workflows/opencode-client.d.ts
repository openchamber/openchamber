import type { OpenCode, SessionApi, SessionCreateInput } from '@opencode/client';

export type WorkflowSessionCreateInput = Omit<SessionCreateInput, 'model'> & {
  model?: (Omit<NonNullable<SessionCreateInput['model']>, 'variant'> & { variant?: string | undefined }) | null | undefined;
};

export type WorkflowSessionRequest = { -readonly [Key in keyof WorkflowSessionCreateInput]: WorkflowSessionCreateInput[Key] };

export interface WorkflowSessionClient {
  session: Pick<SessionApi, 'get' | 'prompt' | 'interrupt' | 'fork' | 'update' | 'switchAgent' | 'switchModel'> & {
    create(input?: WorkflowSessionCreateInput): ReturnType<SessionApi['create']>;
  };
  message: ReturnType<typeof OpenCode.make>['message'];
  model: ReturnType<typeof OpenCode.make>['model'];
  plugin: ReturnType<typeof OpenCode.make>['plugin'];
  agent: Pick<ReturnType<typeof OpenCode.make>['agent'], 'get' | 'list'>;
  shell: Pick<ReturnType<typeof OpenCode.make>['shell'], 'remove'>;
  experimental: { job: Pick<ReturnType<typeof OpenCode.make>['experimental']['job'], 'cancel'> };
}

export type WorkflowClientFactory = (options: Parameters<typeof OpenCode.make>[0]) => WorkflowSessionClient;
