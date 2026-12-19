import React from 'react';

import { pageWindow } from '@/lib/pageWindow';

const ERROR_PARAM = 'account_login_error';

const readError = () => new URLSearchParams(globalThis.window ? pageWindow().location?.search ?? '' : '').get(ERROR_PARAM);

export const useAccountLoginError = (): string | null => {
  const [error] = React.useState(readError);
  React.useEffect(() => {
    if (!error) return;
    const { history, location } = pageWindow();
    const url = new URL(location.href);
    url.searchParams.delete(ERROR_PARAM);
    history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, [error]);
  return error;
};
