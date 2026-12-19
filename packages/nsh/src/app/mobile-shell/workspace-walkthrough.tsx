import { useWalkthroughReview } from "@/components/views/walkthrough/useWalkthroughReview";
import { useWalkthroughReviewedFiles } from "@/components/views/walkthrough/useWalkthroughReviewedFiles";
import { diffCommentOriginFromTarget } from "@/lib/diffCommentOrigin";

import { useHook } from "../../state/hooks/use-hook";
import { MobileWalkthroughScreen } from "../../ui/mobile-walkthrough-screen";
import type { MobileWalkthroughScreenProps } from "../../ui/mobile-walkthrough-screen";

type ScreenInput = Pick<MobileWalkthroughScreenProps, "directory" | "target" | "visible" | "revision">;

function useWalkthroughScreen({ directory, target, visible, revision }: ScreenInput) {
  const review = useWalkthroughReview({ directory, target, visible, needsSourceSelection: false, revision });
  const reviewedFiles = useWalkthroughReviewedFiles({ directory, source: target.source, result: review.entry.result, view: review.view });
  return { review, reviewedFiles };
}

export function MobileWorkspaceWalkthrough(props: MobileWalkthroughScreenProps) {
  const data = useHook(() => useWalkthroughScreen({ directory: props.directory, target: props.target, visible: props.visible, revision: props.revision }));
  return (
    <MobileWalkthroughScreen
      {...props}
      review={data().review}
      walkthroughState={data().reviewedFiles}
      commentOrigin={diffCommentOriginFromTarget(props.target, props.directory)}
    />
  );
}
