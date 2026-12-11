import { openAppLinkWithConfirmation } from '@/components/chat/appLinkConfirmation';
import { Icon } from '@/components/icon/Icon';
import { isExternalHttpUrl } from '@/lib/url';

const CLASS_NAME = 'shrink-0 text-muted-foreground hover:text-foreground';

export function LinkedItemOpenControl({ url }: { url: string }) {
  if (isExternalHttpUrl(url)) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className={CLASS_NAME} onClick={(e) => e.stopPropagation()}>
        <Icon name="external-link" className="h-3.5 w-3.5" />
      </a>
    );
  }
  return (
    <button
      type="button"
      className={CLASS_NAME}
      onClick={(e) => {
        e.stopPropagation();
        void openAppLinkWithConfirmation(url);
      }}
    >
      <Icon name="external-link" className="h-3.5 w-3.5" />
    </button>
  );
}
