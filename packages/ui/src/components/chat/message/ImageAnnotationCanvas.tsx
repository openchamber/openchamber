import React from 'react';
import { arrowHead, bounds, enoughExtent, handles, LINE_HEIGHT, penPath, textPlacement, transformMark, type Mark } from './imageAnnotation';
import type { Annotation } from './useImageAnnotation';
import type { Point, Size } from './imageViewerMath';

function AnnotationInk({ mark, hit = false }: { mark: Mark; hit?: boolean }) {
    const { points, color, width, font = 0, text = '', lines = [] } = mark;
    const [a, b] = points;
    const box = bounds(points);
    switch (mark.kind) {
        case 'pen': return <path d={penPath(points)} />;
        case 'rectangle': return <rect {...box} rx={width} fill="none" />;
        case 'ellipse': return <ellipse cx={box.x + box.width / 2} cy={box.y + box.height / 2} rx={box.width / 2} ry={box.height / 2} fill="none" />;
        case 'arrow': return <>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
            <polygon points={arrowHead(points, width)} fill={hit ? 'transparent' : color} />
        </>;
        case 'text': {
            if (hit) return <rect {...box} fill="transparent" />;
            const { direction, x } = textPlacement(text, box);
            return <text fill={color} stroke="none" fontSize={font} fontFamily="sans-serif" fontWeight="600" direction={direction} textAnchor="start" xmlSpace="preserve">
                {lines.map((line, i) => <tspan key={i} x={x} y={a.y + font * (1 + i * LINE_HEIGHT)}>{line}</tspan>)}
            </text>;
        }
    }
}

type Drag = { pointer: number; start: Point; original: Mark; handle: number; moving: boolean; reopen: boolean };
type Props = { editor: Annotation; size: Size; fit: number; scale: number };

export function ImageAnnotationCanvas({ editor, size, fit, scale }: Props) {
    const { active, marks, selected, editing, tool, layer } = editor;
    const drag = React.useRef<Drag | null>(null);
    const [draft, setDraft] = React.useState<Mark | null>(null);
    const enabled = active && !editor.busy && !editor.pending;
    const position = (e: React.PointerEvent<SVGSVGElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        return {
            x: Math.max(0, Math.min(size.width, (e.clientX - rect.left) * size.width / (rect.width || size.width))),
            y: Math.max(0, Math.min(size.height, (e.clientY - rect.top) * size.height / (rect.height || size.height))),
        };
    };
    const cancel = () => {
        drag.current = null;
        editor.cancelStroke.current = null;
        setDraft(null);
    };
    const begin = (e: React.PointerEvent<SVGSVGElement>) => {
        if (!enabled || e.button !== 0 || editor.space.current || editor.palette) return;
        if (editing) {
            editor.commitText();
            return;
        }
        if (drag.current || (e.pointerType === 'touch' && !e.isPrimary)) {
            cancel();
            return;
        }
        const start = position(e);
        const target = e.target instanceof Element ? e.target : null;
        const handle = Number(target?.getAttribute('data-grip') ?? -1);
        const hit = handle >= 0 ? selected : marks.find(m => m.id === Number(target?.closest('[data-mark]')?.getAttribute('data-mark')));
        const moving = tool === 'select';
        const reopen = moving && handle < 0 && hit?.kind === 'text' && hit.id === selected?.id;
        editor.select(moving && hit ? hit.id : null);
        const original: Mark | undefined = tool === 'select' ? hit : {
            kind: tool, id: ++editor.sequence.current, points: tool === 'pen' ? [start] : [start, start],
            width: editor.weight / fit, color: editor.ink, font: tool === 'text' ? 22 / fit : undefined,
        };
        if (!original) return;
        drag.current = { start, pointer: e.pointerId, original, handle, moving, reopen };
        editor.cancelStroke.current = cancel;
        e.currentTarget.setPointerCapture?.(e.pointerId);
    };
    const update = (e: React.PointerEvent<SVGSVGElement>, finish: boolean) => {
        const current = drag.current;
        if (!current || current.pointer !== e.pointerId) return;
        const { start, handle, original, moving, reopen } = current;
        const end = position(e);
        let next = original;
        if (moving) {
            next = transformMark(original, start, end, handle);
        } else if (original.kind === 'pen') {
            const last = original.points[original.points.length - 1];
            if (!finish && Math.hypot(end.x - last.x, end.y - last.y) < 1.5 / scale) return;
            original.points.push(end);
            next = { ...original, points: original.points.slice() };
        } else if (original.kind !== 'text') next = { ...original, points: [start, end] };
        if (!finish) {
            setDraft(next);
            return;
        }
        cancel();
        if (moving && Math.hypot(end.x - start.x, end.y - start.y) * scale < 1) {
            if (reopen) editor.edit(original, size);
            return;
        }
        if (!moving && original.kind === 'text') editor.edit(original, size);
        else if (enoughExtent(next)) editor.save(next);
    };
    const live = editing ?? draft;
    const visible = live && !marks.some(m => m.id === live.id) ? [...marks, live] : marks;
    const selection = selected && draft?.id === selected.id ? draft : selected;
    const grip = 5 / scale;
    return <>
        <svg viewBox={`0 0 ${size.width} ${size.height}`} data-image-annotations=""
            className="absolute inset-0 size-full touch-none"
            style={{ pointerEvents: enabled ? 'auto' : 'none', cursor: tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair' }}
            onPointerDown={begin} onPointerMove={e => update(e, false)} onPointerUp={e => update(e, true)}
            onMouseDown={e => { if (editor.input.current) e.preventDefault(); }}
            onPointerCancel={cancel} onLostPointerCapture={e => { if (!e.buttons) cancel(); }}>
            <g ref={layer} fill="none" strokeLinecap="round" strokeLinejoin="round">
                {visible.map(item => {
                    const mark = live?.id === item.id ? live : item;
                    return <g key={mark.id} data-mark={mark.id} stroke={mark.color} strokeWidth={mark.width}>
                        <AnnotationInk mark={mark} />
                    </g>;
                })}
            </g>
            {enabled && tool === 'select' && !editing && <g stroke="transparent" fill="none" strokeLinecap="round" strokeLinejoin="round">
                {marks.map(mark => <g key={mark.id} data-mark={mark.id} strokeWidth={Math.max(mark.width, 16 / scale)}>
                    <AnnotationInk mark={mark} hit />
                </g>)}
            </g>}
            {editing && !editing.text && <line x1={editing.points[0].x} y1={editing.points[0].y} x2={editing.points[0].x} y2={editing.points[1].y} stroke={editing.color} strokeWidth={2 / scale} />}
            {selection && !editing && <g className="stroke-primary fill-background" strokeWidth={1.5 / scale}>
                <rect {...bounds(selection.points)} fill="none" pointerEvents="none" strokeDasharray={4 / scale} />
                {handles(selection).map((p, i) => <g key={i}>
                    <circle cx={p.x} cy={p.y} r={grip} pointerEvents="none" />
                    <circle data-grip={i} cx={p.x} cy={p.y} r={16 / scale} fill="transparent" stroke="none" className="cursor-move" />
                </g>)}
            </g>}
        </svg>
    </>;
}
