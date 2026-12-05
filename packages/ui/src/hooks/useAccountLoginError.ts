import React from 'react';

const ERROR_PARAM = 'account_login_error';

const readError = () => new URLSearchParams(globalThis.window?.location?.search ?? '').get(ERROR_PARAM);

export const useAccountLoginError = (): string | null => {
  const [error] = React.useState(readError);
  React.useEffect(() => {
    if (!error) return;
    const url = new URL(window.location.href);
    url.searchParams.delete(ERROR_PARAM);
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, [error]);
  return error;
};
