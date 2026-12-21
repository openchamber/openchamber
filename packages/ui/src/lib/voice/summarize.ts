import { verbalize } from './pronunciation';

export function sanitizeForTTS(text: string, localModel?: string): string {
    if (!text) return '';
    const cleaned = text
        .replace(/```[\s\S]*?```/g, '')
        .replace(/`([^`\n]*)`/g, '$1')
        .replace(/[*_~#]/g, '')
        .replace(/https?:\/\/[^\s]+/g, '')
        .replace(/(^|\s)\/(?:[\w.-]+\/)*[\w.-]+/g, '$1')
        .replace(/^\s*[$#>]\s*/gm, '')
        .replace(/[[\]{}()<>|&;]/g, ' ')
        .replace(/\\/g, '')
        .replace(/\r\n?/g, '\n')
        .replace(/[^\S\n]+/g, ' ')
        .replace(/ *\n */g, '\n')
        .replace(/\n+/g, '\n')
        .trim();
    const spoken = verbalize(cleaned, localModel);
    return spoken.replace(/([\w.])\/([\w.])/g, '$1 slash $2');
}

export function ensureLineTerminalPunctuation(text: string): string {
    return text
        .split('\n')
        .map((line) => (/[\p{L}\p{N}]$/u.test(line) ? line + '.' : line))
        .join('\n');
}
