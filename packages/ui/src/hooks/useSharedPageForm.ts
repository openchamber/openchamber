import React from 'react';
import type { PageQuestions } from '@/components/chat/sharePages/received/answerReview';

export function useSharedPageForm(program: string | null) {
  const [form, setForm] = React.useState<PageQuestions | null>(null);
  React.useEffect(() => {
    setForm(null);
    if (!program) return;
    let live = true;
    void import('@/components/chat/sharePages/questions').then(({ sharePageForm }) => {
      if (live) setForm(sharePageForm(program));
    }, () => undefined);
    return () => { live = false; };
  }, [program]);
  return form;
}
