import { Button, ButtonFeedback } from '@/components/ui/button';
import type { ControlFeedback } from './useBlockDelivery';

export function SendButton({ label, disabled, feedback, onSend }: { label: string; disabled: boolean; feedback: ControlFeedback; onSend: () => void }) {
  return (
    <Button type="button" className="w-fit" disabled={disabled} aria-busy={feedback === 'pending'} onClick={onSend}>
      <ButtonFeedback state={feedback}>{label}</ButtonFeedback>
    </Button>
  );
}
