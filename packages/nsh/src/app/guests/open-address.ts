import { grantedUrlSchemes, openGuestLink } from "@/lib/guests/open-url";
import { getUrlScheme, isAppLinkUrl } from "@/lib/url";

import { openConfirmedAppLink } from "../../host/open-app-link";

export const openGuestAddress: typeof openGuestLink = async (url, directory, supported, showTrackerItem, guest) => {
  const scheme = getUrlScheme(url);
  if (guest && scheme && isAppLinkUrl(url) && grantedUrlSchemes(guest).includes(scheme)) return (await openConfirmedAppLink(url)).opened;
  return openGuestLink(url, directory, supported, showTrackerItem, guest);
};
