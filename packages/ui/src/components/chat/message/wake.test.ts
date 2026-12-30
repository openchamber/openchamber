import { expect, test } from 'bun:test';
import { formatMessage } from '@/lib/i18n';
import { dict } from '@/lib/i18n/messages/en';
import type { SyntheticMessage } from '@/lib/opencode/model';
import { NAME_SLOT, readWake } from './wake';

const report: SyntheticMessage = {
    role: 'synthetic', id: 'report', sessionID: 'parent', time: { created: 1 },
    metadata: { source: 'subagent', childID: 'child', agent: 'reviewer', state: 'completed' },
    description: 'Check tests', text: '{"count":5}',
};

function label(message: SyntheticMessage, template?: string) {
    const wake = readWake(message, (key, params) => formatMessage(dict, key, params), [], template);
    if (!wake) throw new Error('Expected a subagent report');
    return [wake.title.replace(NAME_SLOT, () => wake.name), wake.icon, wake.failed];
}

test('a subagent title keeps the report state and icon', () => {
    for (const [state, status, icon] of [
        ['completed', 'finished', 'ai-agent'], ['error', 'failed', 'error-warning'], ['cancelled', 'stopped', 'close-circle'],
    ]) {
        const message = { ...report, metadata: { ...report.metadata, state } };
        expect(label(message)).toEqual([`Subagent ${status}: Check tests`, icon, state === 'error']);
        expect(label(message, '{input.agent}')).toEqual([`Subagent ${status}: reviewer · Check tests`, icon, state === 'error']);
    }
    const running = { ...report, metadata: { ...report.metadata, state: 'running' } };
    expect(label(running, '{input.agent}')).toEqual(['reviewer · Check tests', 'ai-agent', false]);
});

test('the title reads real report fields and leaves out missing or repeated text', () => {
    const unnamed = { ...report, metadata: { source: 'subagent', state: 'completed', childID: 'child' } };
    expect(label(unnamed, '{input.agent}')).toEqual(label(unnamed));
    expect(label(report, '{input.description}')).toEqual(label(report));
    expect(label(report, '{metadata.sessionID} ({output.count})')[0]).toBe('Subagent finished: child (5) · Check tests');
    expect(label({ ...report, text: 'ok\u0000' }, '{output}')[0]).toBe('Subagent finished: ok · Check tests');
    expect(label({ ...report, description: '  ' }, '{input.agent}')[0]).toBe('Subagent finished: reviewer');
});

test('a task stays visible when its text is only part of the title', () => {
    const review = { ...report, description: 'review' };
    expect(label(review, '{input.agent}')[0]).toBe('Subagent finished: reviewer · review');
    expect(label(review, '{input.agent}: {input.description}')[0]).toBe('Subagent finished: reviewer: review');
    expect(label({ ...review, description: 'reviewer' }, '{input.agent}')[0]).toBe('Subagent finished: reviewer');
    const long = { ...report, description: 'Check tests '.repeat(200) };
    expect(String(label(long, '{input.description}')[0]).match(/Subagent finished: Check/g)).toHaveLength(1);
    expect(label(long, '{input.description}')[0]).not.toContain(' · ');
});
