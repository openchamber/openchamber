import { guestKnowledgeCalls, type GuestKnowledgeClient } from './knowledge-client.ts';
import type { HostKnowledgeMessage } from './knowledge.ts';
import { guestWorkflowsCalls, type GuestWorkflowsClient } from './workflows-client.ts';
import type { HostWorkflowRunsMessage } from './workflows.ts';

export type GuestReadClient = GuestKnowledgeClient & GuestWorkflowsClient;

type ReadTransport = Parameters<typeof guestKnowledgeCalls>[0] & Parameters<typeof guestWorkflowsCalls>[0];

export const guestReadCalls = (transport: ReadTransport) => {
  const knowledge = guestKnowledgeCalls(transport);
  const workflows = guestWorkflowsCalls(transport);
  return {
    calls: { ...knowledge.calls, ...workflows.calls },
    push: (message: HostKnowledgeMessage | HostWorkflowRunsMessage) => {
      if (message.type === 'knowledge') knowledge.push(message);
      else workflows.push(message);
    },
    dispose: () => {
      knowledge.dispose();
      workflows.dispose();
    },
  };
};
