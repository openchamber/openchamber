import type { ToolPopupContent } from "@/components/chat/message/types";
import type { ToolPart } from "@/lib/opencode/model";
import { generatedImagePaths, proposedWorkflowRunId, requestedSecret, requestedSecretForget, requestedSecretRun } from "@/lib/opencode/tools";

import { GeneratedImages } from "./generated-images";
import { ShownPage } from "./html-render-frame";
import { SecretForgetCard, SecretRequestCard, SecretRunCard } from "./secret-request-card";
import { WorkflowRunCard } from "./workflow-run-card";

export type ShownToolCardProps = {
  part: ToolPart;
  onShowPopup?: (content: ToolPopupContent) => void;
  testID?: string;
  workflow?: Omit<Parameters<typeof WorkflowRunCard>[0], "sessionId" | "runId" | "testID">;
  images?: Omit<Parameters<typeof GeneratedImages>[0], "part" | "paths" | "onShowPopup" | "testID">;
  page?: Omit<Parameters<typeof ShownPage>[0], "part" | "testID">;
  secretRequest?: Omit<Parameters<typeof SecretRequestCard>[0], "part" | "request">;
  secretRun?: Omit<Parameters<typeof SecretRunCard>[0], "part" | "run">;
  secretForget?: Omit<Parameters<typeof SecretForgetCard>[0], "part">;
};

export function ShownToolCard(props: ShownToolCardProps) {
  const card = () => {
    const { part, testID } = props;
    const { tool, state } = part;
    const runId = proposedWorkflowRunId(tool, state);
    if (runId) return <WorkflowRunCard {...props.workflow} sessionId={part.sessionID} runId={runId} testID={testID} />;
    const paths = generatedImagePaths(tool, state);
    if (paths.length > 0) return <GeneratedImages {...props.images} part={part} paths={paths} onShowPopup={props.onShowPopup} testID={testID} />;
    const secret = requestedSecret(tool, state);
    if (secret) return <SecretRequestCard {...props.secretRequest} part={part} request={secret} />;
    const secretRun = requestedSecretRun(tool, state);
    if (secretRun) return <SecretRunCard {...props.secretRun} part={part} run={secretRun} />;
    if (requestedSecretForget(tool, state)) return <SecretForgetCard {...props.secretForget} part={part} />;
    return <ShownPage {...props.page} part={part} testID={testID} />;
  };
  return <>{card()}</>;
}
