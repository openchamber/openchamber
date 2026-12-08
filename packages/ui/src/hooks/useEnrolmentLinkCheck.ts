import React from 'react';

export type EnrolmentLinkCheck = { state: 'loading' } | { state: 'shown'; code: string } | { state: 'wrong' } | { state: 'failed' };

export const useEnrolmentLinkCheck = (
  enrolmentId: string | null,
  code: string,
  checkCode: (enrolmentId: string, code: string) => Promise<string | null>,
): EnrolmentLinkCheck | null => {
  const [check, setCheck] = React.useState<EnrolmentLinkCheck | null>(null);
  React.useEffect(() => {
    if (!enrolmentId) {
      setCheck(null);
      return;
    }
    let current = true;
    setCheck({ state: 'loading' });
    checkCode(enrolmentId, code).then(
      (shown) => { if (current) setCheck(shown ? { state: 'shown', code: shown } : { state: 'wrong' }); },
      () => { if (current) setCheck({ state: 'failed' }); },
    );
    return () => { current = false; };
  }, [enrolmentId, code, checkCode]);
  return check;
};
