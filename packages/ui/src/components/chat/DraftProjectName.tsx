import React from 'react';
import { useWidthMorph } from '@/lib/motion/useSizeMorph';
import { useDraftProjectPickerOpen } from '@/components/chat/composer/state/draftProjectPickerRequest';

const Segmenter = globalThis.Intl?.Segmenter;
const graphemes = Segmenter ? new Segmenter() : null;

const leadingPunctuation = (text: string): string => text.match(/^\s*\p{P}+/u)?.[0] ?? '';

const lastGraphemeStart = (label: string): number => {
    const end = label.endsWith('⁩') ? label.length - 1 : label.length;
    return graphemes?.segment(label).containing(end - 1)?.index
        ?? label.slice(0, end).match(/\P{M}\p{M}*$/u)?.index
        ?? label.length;
};

const MORPH_CLASS = 'inline-block max-w-full align-top font-medium data-[width-morphing]:overflow-hidden data-[width-morphing]:supports-[overflow:clip]:overflow-x-clip data-[width-morphing]:supports-[overflow:clip]:overflow-y-visible data-[width-morphing]:whitespace-nowrap';

const PickerTarget: React.FC<{ onOpenPicker?: () => void; children: React.ReactNode }> = ({ onOpenPicker, children }) => {
    const pickerOpen = useDraftProjectPickerOpen();
    if (!onOpenPicker) return <>{children}</>;
    return (
        <button
            type="button"
            onClick={onOpenPicker}
            aria-haspopup="dialog"
            aria-expanded={pickerOpen}
            data-draft-project-picker-request=""
            className="relative isolate inline-block max-w-full cursor-pointer align-top text-start before:absolute before:-inset-x-1.5 before:-inset-y-2 before:-z-10 before:rounded-md hover:before:bg-[var(--interactive-hover)] focus-visible:bg-none focus-visible:before:bg-[var(--interactive-hover)]"
        >
            {children}
        </button>
    );
};

export const DraftProjectName: React.FC<{ label: string; trailingText?: string; onOpenPicker?: () => void }> = ({ label, trailingText, onOpenPicker }) => {
    const ref = React.useRef<HTMLSpanElement>(null);
    useWidthMorph(ref);
    if (trailingText === undefined) {
        return <PickerTarget onOpenPicker={onOpenPicker}><span ref={ref} className="inline-block max-w-full overflow-hidden supports-[overflow:clip]:overflow-x-clip supports-[overflow:clip]:overflow-y-visible whitespace-nowrap align-top font-medium">{label}</span></PickerTarget>;
    }

    const punctuation = leadingPunctuation(trailingText);
    const words = trailingText.slice(punctuation.length);
    if (!punctuation) {
        return <><PickerTarget onOpenPicker={onOpenPicker}><span ref={ref} className={MORPH_CLASS}>{label}</span></PickerTarget>{words}</>;
    }

    const joinAt = lastGraphemeStart(label);
    const suffix = <span className="font-normal">{punctuation}</span>;
    return (
        <>
            <PickerTarget onOpenPicker={onOpenPicker}>
                <span ref={ref} className={MORPH_CLASS}>
                    {label.slice(0, joinAt)}
                    {joinAt < label.length ? <span className="whitespace-nowrap">{label.slice(joinAt)}{suffix}</span> : suffix}
                </span>
            </PickerTarget>
            {words}
        </>
    );
};
