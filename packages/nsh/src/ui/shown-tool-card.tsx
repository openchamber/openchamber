import { computed } from "nsh";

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
  const runId = computed(() => proposedWorkflowRunId(props.part.tool, props.part.state));
  const paths = computed(() => generatedImagePaths(props.part.tool, props.part.state));
  const secret = computed(() => requestedSecret(props.part.tool, props.part.state));
  const secretRun = computed(() => requestedSecretRun(props.part.tool, props.part.state));
  const forgets = computed(() => requestedSecretForget(props.part.tool, props.part.state));
  const isPage = () => !runId() && paths().length === 0 && !secret() && !secretRun() && !forgets();
  return (
    <>
      <If when={runId()}>
        {(id) => <WorkflowRunCard {...props.workflow} sessionId={props.part.sessionID} runId={id()} testID={props.testID} />}
      </If>
      <If when={paths().length > 0}>
        <GeneratedImages {...props.images} part={props.part} paths={paths()} onShowPopup={props.onShowPopup} testID={props.testID} />
      </If>
      <If when={secret()}>
        {(request) => <SecretRequestCard {...props.secretRequest} part={props.part} request={request()} />}
      </If>
      <If when={secretRun()}>
        {(run) => <SecretRunCard {...props.secretRun} part={props.part} run={run()} />}
      </If>
      <If when={forgets()}>
        <SecretForgetCard {...props.secretForget} part={props.part} />
      </If>
      <If when={isPage()}>
        <ShownPage {...props.page} part={props.part} testID={props.testID} />
      </If>
    </>
  );
}
