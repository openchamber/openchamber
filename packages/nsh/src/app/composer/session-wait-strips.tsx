import { changeRequestTermOfUrl, useRepositoryUrlMatcher } from "@/lib/source-control/repositoryUrlMatcher";
import { selectAutoReviewRun, selectAutoReviewRunning, useAutoReviewStore } from "@/stores/useAutoReviewStore";
import { stopPrWatch } from "@/sync/pr-watch-sync";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { AutoReviewStrip } from "../../ui/auto-review-strip";
import { ExtensionWaitStrip } from "../../ui/extension-wait-strip";
import { PullRequestWatchStrip } from "../../ui/pull-request-watch-strip";

export type SessionWaitStripsProps = { sessionId: string; directory?: string };

export const reviewLoopRunning = (chat: { draft: boolean; sessionId?: string | null; directory?: string | null }) =>
  select(useAutoReviewStore, (state) => !chat.draft && selectAutoReviewRunning(chat.sessionId, chat.directory)(state));

export function SessionWaitStrips(props: SessionWaitStripsProps) {
  const run = select(useAutoReviewStore, (state) => selectAutoReviewRun(props.sessionId, props.directory)(state));
  const urls = useHook(useRepositoryUrlMatcher);
  return (
    <>
      <AutoReviewStrip testID="composer-auto-review" run={run()} removeRun={useAutoReviewStore.getState().removeRun} />
      <PullRequestWatchStrip testID="composer-pr-watch" sessionId={props.sessionId} changeRequestTermOfUrl={(url) => changeRequestTermOfUrl(url, urls())} stopPrWatch={stopPrWatch} />
      <ExtensionWaitStrip testID="composer-extension-wait" sessionId={props.sessionId} />
    </>
  );
}
