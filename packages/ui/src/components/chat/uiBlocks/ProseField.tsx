import React from 'react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useUIStore } from '@/stores/useUIStore';

const PHONE_KEYBOARD = { autoCorrect: 'on', autoCapitalize: 'sentences', spellCheck: true } as const;

const useProseKeyboard = () => (useUIStore((state) => state.isMobile) ? PHONE_KEYBOARD : null);

export function ProseTextarea(props: React.ComponentProps<typeof Textarea>) {
  const keyboard = useProseKeyboard();
  return <Textarea {...keyboard} {...props} />;
}

export function ProseInput(props: React.ComponentProps<typeof Input>) {
  const keyboard = useProseKeyboard();
  return <Input {...keyboard} {...props} />;
}
