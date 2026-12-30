import React from 'react';
import { useWidthMorph } from '@/lib/motion/useSizeMorph';

const Segmenter = globalThis.Intl?.Segmenter;
const graphemes = Segmenter ? new Segmenter() : null;

const lastGraphemeStart = (label: string): number => {
    const end = label.endsWith('⁩') ? label.length - 1 : label.length;
    return graphemes?.segment(label).containing(end - 1)?.index
        ?? label.slice(0, end).match(/\P{M}\p{M}*$/u)?.index
        ?? label.length;
};

const MORPH_CLASS = 'inline-block max-w-full align-top font-medium data-[width-morphing]:overflow-hidden data-[width-morphing]:supports-[overflow:clip]:overflow-x-clip data-[width-morphing]:supports-[overflow:clip]:overflow-y-visible data-[width-morphing]:whitespace-nowrap';

export const DraftProjectName: React.FC<{ label: string; punctuation: string; interactive?: boolean }> = ({ label, punctuation, interactive }) => {
    const ref = React.useRef<HTMLSpanElement>(null);
    useWidthMorph(ref);
    const labelClass = interactive ? 'underline decoration-dashed decoration-1 underline-offset-[0.2em]' : undefined;
    if (!punctuation) {
        return <span ref={ref} className={MORPH_CLASS}><span className={labelClass}>{label}</span></span>;
    }

    const joinAt = lastGraphemeStart(label);
    const suffix = <span className="font-normal">{punctuation}</span>;
    return (
        <span ref={ref} className={MORPH_CLASS}>
            <span className={labelClass}>{label.slice(0, joinAt)}</span>
            {joinAt < label.length ? <span className="whitespace-nowrap"><span className={labelClass}>{label.slice(joinAt)}</span>{suffix}</span> : suffix}
        </span>
    );
};
