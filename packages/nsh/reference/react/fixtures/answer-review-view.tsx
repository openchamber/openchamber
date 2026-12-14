import { useLayoutEffect, useRef } from "react";

import { AnswerReviewView } from "@/components/chat/sharePages/received/AnswerReviewView";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { answerReviewViewColumns, answerReviewViewLocale } from "../../../src/ui/answer-review-view.states";

type Frame = (typeof answerReviewViewColumns)[number]["frames"][number];

function identify(element: Element | null | undefined, id: string, shown = true) {
  if (shown) element?.setAttribute("data-testid", id);
  else element?.removeAttribute("data-testid");
}

function ReviewCase({ frame, columnWidth }: { frame: Frame; columnWidth: number }) {
  const { id, review, open, width, direction = "ltr" } = frame;
  const container = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = container.current?.firstElementChild;
    const details = root?.querySelector("details");
    if (!root || !details) return;

    identify(root, id);
    identify(root.querySelector("[role=alert]"), `${id}-problem`);
    const content = details.previousElementSibling;
    const contentID = `${id}-content`;
    identify(content, contentID);
    if (review.kind === "plan" && review.comments.length) {
      Array.from(content?.children ?? []).forEach((item, index) => {
        const row = `${contentID}-step-${index}`;
        identify(item, row);
        identify(item.firstElementChild?.children[0], `${row}-number`);
        identify(item.firstElementChild?.children[1], `${row}-title`);
        identify(item.children[1], `${row}-comment`);
      });
    }
    if (review.kind === "form" && (review.rows.length || review.note)) {
      review.rows.forEach((value, index) => {
        const item = content?.children[index];
        const row = `${contentID}-row-${index}`;
        identify(item, row);
        identify(item?.querySelector("dt"), `${row}-label`);
        const descriptions = item?.querySelectorAll("dd");
        if (value.value) identify(descriptions?.[0], `${row}-value`);
        if (value.note) identify(descriptions?.[value.value ? 1 : 0], `${row}-note`);
      });
      if (review.note) {
        const note = content?.lastElementChild;
        identify(note, `${contentID}-note`);
        identify(note?.querySelector("dt"), `${contentID}-note-label`);
        identify(note?.querySelector("dd"), `${contentID}-note-value`);
      }
    }

    const technical = `${id}-technical`;
    identify(details, technical);
    identify(details.querySelector("summary"), `${technical}-trigger`);
    details.open = open ?? false;
    const tagExpandedBody = () => {
      const body = details.querySelector("dl");
      identify(body, `${technical}-body`, details.open);
      const summary = body?.firstElementChild;
      identify(summary, `${technical}-summary`, details.open);
      identify(summary?.querySelector("dt"), `${technical}-summary-label`, details.open);
      identify(summary?.querySelector("dd"), `${technical}-summary-value`, details.open);
      review.fields.forEach((field, index) => {
        const row = body?.children[index + 1];
        const fieldID = `${technical}-field-${index}`;
        identify(row, fieldID, details.open);
        identify(row?.querySelector("dt"), `${fieldID}-key`, details.open);
        identify(row?.querySelector(field.type === "json" ? "pre" : "dd"), `${fieldID}-value`, details.open);
      });
    };
    tagExpandedBody();
    const observer = new MutationObserver(tagExpandedBody);
    observer.observe(details, { attributes: true, attributeFilter: ["open"] });
    return () => observer.disconnect();
  }, [id, open, review]);

  return (
    <div
      ref={container}
      dir={direction}
      data-testid={`${id}-frame`}
      style={{ width: width ?? columnWidth, ...{ "--oc-ui-start": direction === "rtl" ? "right" : "left" } }}
    >
      <AnswerReviewView review={review} />
    </div>
  );
}

export function AnswerReviewViewFixture() {
  const locale = useI18nStore((state) => state.locale);
  useLayoutEffect(() => {
    void useI18nStore.getState().setLocale(answerReviewViewLocale);
  }, []);
  if (locale !== answerReviewViewLocale) return null;

  return (
    <I18nProvider>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16, fontSize: 13, lineHeight: "20px" }}>
        {answerReviewViewColumns.map(({ width, frames }) => (
          <div key={frames[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", width, gap: 12 }}>
            {frames.map((frame) => <ReviewCase key={frame.id} frame={frame} columnWidth={width} />)}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
