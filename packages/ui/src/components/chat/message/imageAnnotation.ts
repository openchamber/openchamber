import { hasRightToLeftText } from '@/lib/i18n/textDirection';
import type { Point, Size } from './imageViewerMath';

export const shortcuts = { select: 'V', pen: 'P', text: 'T', rectangle: 'R', ellipse: 'O', arrow: 'A' } as const;
export const tools = ['select', 'pen', 'text', 'rectangle', 'ellipse', 'arrow'] as const;
export type Tool = keyof typeof shortcuts;
export type Mark = {
    id: number;
    kind: Exclude<Tool, 'select'>;
    color: string;
    width: number;
    points: Point[];
    text?: string;
    lines?: string[];
    font?: number;
};

type History = { past: Mark[][]; marks: Mark[]; future: Mark[][] };
export const emptyHistory: History = { past: [], marks: [], future: [] };

export function history(state: History, action: Mark[] | 'undo' | 'redo' | 'reset'): History {
    if (action === 'reset') return emptyHistory;
    const { past, marks, future } = state;
    if (action === 'undo') return past.length ? { past: past.slice(0, -1), marks: past[past.length - 1], future: [marks, ...future] } : state;
    if (action === 'redo') return future.length ? { past: [...past, marks], marks: future[0], future: future.slice(1) } : state;
    return { past: [...past.slice(-99), marks], marks: action, future: [] };
}

export function bounds(points: Point[]) {
    let { x, y } = points[0];
    let right = x;
    let bottom = y;
    for (const p of points) {
        x = Math.min(x, p.x);
        y = Math.min(y, p.y);
        right = Math.max(right, p.x);
        bottom = Math.max(bottom, p.y);
    }
    return { x, y, width: right - x, height: bottom - y };
}

export function textPlacement(text: string, box: { x: number; width: number }) {
    const first = text.match(/\p{L}/u)?.[0];
    return first && hasRightToLeftText(first)
        ? { direction: 'rtl', x: box.x + box.width }
        : { direction: 'ltr', x: box.x };
}

export const LINE_HEIGHT = 1.2;
const MIN_LINE_EMS = 12;
const EDGE_INSET_EMS = 0.4;
const FONT_SHRINK = 0.9;

function wrapText(text: string, limit: number, measure: (line: string) => number) {
    const lines: string[] = [];
    for (const paragraph of text.split('\n')) {
        let line = '';
        for (const token of paragraph.match(/\s+|\S+/g) ?? []) {
            if (measure(line + token) <= limit) {
                line += token;
                continue;
            }
            if (line.trim()) lines.push(line.trimEnd());
            line = '';
            if (!token.trim()) continue;
            for (const char of token) {
                if (line && measure(line + char) > limit) {
                    lines.push(line);
                    line = '';
                }
                line += char;
            }
        }
        lines.push(line);
    }
    return lines;
}

export function placeText(mark: Mark, text: string, size: Size, measure: (line: string) => number): Mark {
    const fullFont = mark.font ?? 1;
    const [start] = mark.points;
    const layout = (font: number): Mark => {
        const measureAt = (line: string) => measure(line) * font / fullFont;
        const inset = font * EDGE_INSET_EMS;
        const lines = wrapText(text, Math.max(size.width - inset - start.x, Math.min(size.width - inset * 2, MIN_LINE_EMS * font)), measureAt);
        const width = Math.max(font, ...lines.map(measureAt));
        const height = lines.length * font * LINE_HEIGHT;
        if (height > size.height - inset && font > 1) return layout(Math.max(1, font * FONT_SHRINK));
        const x = Math.max(0, Math.min(start.x, size.width - inset - width));
        const y = Math.max(0, Math.min(start.y, size.height - inset - height));
        return { ...mark, font, text, lines, points: [{ x, y }, { x: x + width, y: y + height }] };
    };
    return layout(fullFont);
}

export function enoughExtent(mark: Mark) {
    const { width, height } = bounds(mark.points);
    if (mark.kind === 'text' || mark.kind === 'pen') return true;
    return (mark.kind === 'arrow' ? Math.hypot(width, height) : Math.min(width, height)) >= 2 * mark.width;
}

export function handles(mark: Mark) {
    if (mark.kind === 'arrow') return mark.points;
    const { x, y, width, height } = bounds(mark.points);
    return [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
}

export function transformMark(mark: Mark, start: Point, end: Point, handle: number): Mark {
    if (handle < 0) return { ...mark, points: mark.points.map(p => ({ x: p.x + end.x - start.x, y: p.y + end.y - start.y })) };
    if (mark.kind === 'arrow') return { ...mark, points: mark.points.map((p, i) => i === handle ? end : p) };
    const corners = handles(mark);
    const fixed = corners[(handle + 2) % 4];
    const grip = corners[handle];
    const scale = (axis: keyof Point) => grip[axis] === fixed[axis] ? 1 : (end[axis] - fixed[axis]) / (grip[axis] - fixed[axis]);
    const sx = mark.font ? Math.max(0.1, scale('x'), scale('y')) : scale('x');
    const sy = mark.font ? sx : scale('y');
    return {
        ...mark, font: mark.font && mark.font * sx,
        points: mark.points.map(p => ({ x: fixed.x + (p.x - fixed.x) * sx, y: fixed.y + (p.y - fixed.y) * sy })),
    };
}

export function penPath(points: Point[]) {
    const first = points[0];
    let path = `M${first.x} ${first.y}`;
    for (let i = 1; i < points.length - 1; i++) {
        const p = points[i];
        const q = points[i + 1];
        path += ` Q${p.x} ${p.y} ${(p.x + q.x) / 2} ${(p.y + q.y) / 2}`;
    }
    const last = points[points.length - 1];
    return path + ` L${last.x} ${last.y}`;
}

export function arrowHead([a, b]: Point[], width: number) {
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const length = Math.min(width * 4, Math.hypot(b.y - a.y, b.x - a.x) * 0.65);
    return [0.48, 0, -0.48].map(offset => offset === 0 ? `${b.x},${b.y}` :
        `${b.x - length * Math.cos(angle + offset)},${b.y - length * Math.sin(angle + offset)}`).join(' ');
}
