import { useLayoutEffect } from "react";

import { ReviewerPerson, ReviewerState } from "@/components/references/ReviewerChip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";

import { reviewerChipStates } from "../../../src/ui/reviewer-chip.states";
import { Tagger } from "./tag";

function tagParts(root: HTMLElement) {
  for (const { id, props } of reviewerChipStates) {
    const chip = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    chip?.setAttribute("data-testid", id);
    const person = props.state ? chip?.firstElementChild : chip;
    const personId = props.state ? `${id}-person` : id;
    person?.setAttribute("data-testid", personId);
    person?.lastElementChild?.setAttribute("data-testid", `${personId}-login`);
    if (props.person.avatarUrl) person?.firstElementChild?.setAttribute("data-testid", `${personId}-avatar`);
    if (!props.state) continue;
    person?.nextElementSibling?.setAttribute("data-testid", `${id}-marker`);

    const status = chip?.lastElementChild;
    const text = status?.firstChild;
    if (status?.classList.contains("sr-only") && text?.nodeType === Node.TEXT_NODE) {
      const contents = document.createElement("span");
      contents.style.display = "contents";
      contents.append(text);
      status.append(contents);
    }
  }
}

export function ReviewerPersonFixture() {
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: "ar", dictionary: dict });
  }, []);
  return (
    <I18nProvider>
      <div dir="ltr" className="flex flex-col items-start gap-3 bg-background p-4 text-[13.5px] leading-[20px] text-foreground">
        {reviewerChipStates.map(({ id, width, direction, kind, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} className="flex items-start" style={{ width }}>
            {kind === "person" ? <ReviewerPerson person={props.person} /> : <ReviewerState {...props} />}
          </div>
        ))}
        <Tagger apply={tagParts} />
      </div>
    </I18nProvider>
  );
}
