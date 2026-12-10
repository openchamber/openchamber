import { Icon } from "@/components/icon/Icon";
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS } from "@/components/ui/mobileHeader";

export function MobileHeaderFixture() {
  return (
    <div style={{ width: 390, padding: 16 }}>
      <div data-testid="header" className={MOBILE_HEADER_CLASS}>
        <button type="button" data-testid="header-back" aria-label="Back" className={MOBILE_HEADER_BUTTON_CLASS}>
          <Icon name="arrow-left-s" className="size-5" />
        </button>
        <span data-testid="header-title" className={`${MOBILE_HEADER_TITLE_CLASS} min-w-0 flex-1 truncate`}>Session title</span>
        <button type="button" data-testid="header-more" aria-label="More" className={MOBILE_HEADER_BUTTON_CLASS}>
          <Icon name="more-2" className="size-5" />
        </button>
      </div>
    </div>
  );
}
