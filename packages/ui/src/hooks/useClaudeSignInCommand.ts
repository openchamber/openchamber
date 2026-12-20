import React from 'react';
import { fetchClaudeSignIn } from '@/lib/environmentApi';

type SignInCommand = Awaited<ReturnType<typeof fetchClaudeSignIn>>;

const MANUAL: SignInCommand = { command: null };

export const useClaudeSignInCommand = (home: string | null, enabled: boolean): SignInCommand => {
  const [resolved, setResolved] = React.useState({ home, signIn: MANUAL });
  React.useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    fetchClaudeSignIn(home).then(
      (signIn) => { if (!cancelled) setResolved({ home, signIn }); },
      (error) => console.warn('Claude sign-in stays manual:', error),
    );
    return () => { cancelled = true; };
  }, [enabled, home]);
  return enabled && resolved.home === home ? resolved.signIn : MANUAL;
};
