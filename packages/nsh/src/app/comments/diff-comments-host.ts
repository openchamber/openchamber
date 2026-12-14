import { useDiffComments } from "../../ported/components/views/pierreDiff/useDiffComments";
import { useHook } from "../../state/hooks/use-hook";
import type { DiffCommentsHost } from "../../ui/diff-comments";

export const diffCommentsHost: DiffCommentsHost = (input) => useHook(() => useDiffComments(input));
