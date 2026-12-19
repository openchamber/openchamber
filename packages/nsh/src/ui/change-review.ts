import { context } from "nsh";
import type { Accessor } from "nsh";

import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";

export const ChangeReviewContext = context<Accessor<ChangeRequestReview | null>>(() => null);
