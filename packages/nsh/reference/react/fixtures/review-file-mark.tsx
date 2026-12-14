import { ReviewFileMark } from "@/components/review/ReviewFileMark";
import { ChangeRequestReviewContext } from "@/components/review/useChangeRequestReview";
import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { I18nContext } from "@/lib/i18n/react-context";

import { reviewFileMarkStates } from "../../../src/ui/review-file-mark.states";
import { Tag } from "./tag";

const readonlyReview = {
  canWrite: false,
  fileComments: false,
  addComment: async () => false,
  updateComment: async () => false,
  deleteComment: async () => false,
  attachThread: () => {},
  submit: async () => false,
  discard: async () => false,
} satisfies Omit<ChangeRequestReview, "state" | "readFailed">;

function FileMarks() {
  const i18n = useI18n();
  return (
    <I18nContext.Provider value={{ ...i18n, locale: "ar", direction: "rtl", t: (key, params) => formatMessage(arabic, key, params) }}>
      <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {reviewFileMarkStates.map(({ id, width, direction, props: { path, review } }) => (
          <ChangeRequestReviewContext.Provider key={id} value={review ? { ...readonlyReview, ...review } : null}>
            <div dir={direction} data-testid={`${id}-frame`} style={{ display: "flex", alignItems: "center", minHeight: 16, width }}>
              <Tag id={id}>
                <ReviewFileMark path={path} />
              </Tag>
            </div>
          </ChangeRequestReviewContext.Provider>
        ))}
      </div>
    </I18nContext.Provider>
  );
}

export function ReviewFileMarkFixture() {
  return <I18nProvider><FileMarks /></I18nProvider>;
}
