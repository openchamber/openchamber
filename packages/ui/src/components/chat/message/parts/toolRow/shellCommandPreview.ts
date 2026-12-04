import { commandPreview } from '@/lib/opencode/toolRowPreview';
import { normalizeDisplayPath } from './toolPaths';

export type ShellTokenKind =
    | 'plain'
    | 'command'
    | 'keyword'
    | 'string'
    | 'flag'
    | 'variable'
    | 'operator'
    | 'comment';

export interface ShellCommandToken {
    kind: ShellTokenKind;
    text: string;
}

export const SHELL_TOKEN_CLASS = {
    command: 'oc-sh-cmd',
    keyword: 'oc-sh-kw',
    string: 'oc-sh-str',
    variable: 'oc-sh-var',
    flag: 'oc-sh-flag',
    operator: 'oc-sh-op',
    comment: 'oc-sh-comment',
} as const satisfies Record<Exclude<ShellTokenKind, 'plain'>, string>;

const LEADING_CD = /^cd\s+(?:"([^"]+)"|'([^']+)'|((?:\\.|[^\s;&|])+))\s*(?:&&|;)\s*([\s\S]+)$/;
const ENV_ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)(=.*)$/;
const WINDOWS_ABSOLUTE = /^[A-Za-z]:[\\/]/;

const SHELL_KEYWORDS = new Set([
    'if', 'then', 'else', 'elif', 'fi',
    'for', 'do', 'done',
    'while', 'until', 'case', 'esac',
    'export', 'local', 'unset', 'return', 'exit', 'function',
]);

const COMMAND_PREFIX_KEYWORDS = new Set(['if', 'elif', 'then', 'do', 'else', 'while', 'until']);
const COMMAND_WRAPPERS = new Set(['sudo', 'env', 'time', 'exec', 'nohup', 'nice', 'command', 'builtin']);

const unescapeShellPath = (value: string): string => value.replace(/\\(.)/g, '$1');

const isWhitespace = (ch: string): boolean => ch === ' ' || ch === '\t' || ch === '\r';
const isOperatorStart = (ch: string): boolean => ch === '&' || ch === '|' || ch === ';' || ch === '>' || ch === '<' || ch === '(' || ch === ')';

const resolveEffectiveDirectory = (currentDirectory: string, workdir?: string): string => {
    const normalizedCurrent = normalizeDisplayPath(currentDirectory);
    const trimmedWorkdir = workdir?.trim() ?? '';
    if (!trimmedWorkdir) return normalizedCurrent;
    const normalizedWorkdir = normalizeDisplayPath(trimmedWorkdir);
    if (normalizedWorkdir.startsWith('/') || WINDOWS_ABSOLUTE.test(normalizedWorkdir)) {
        return normalizedWorkdir;
    }
    return normalizedCurrent && normalizedCurrent !== '/'
        ? normalizeDisplayPath(`${normalizedCurrent}/${normalizedWorkdir}`)
        : normalizedWorkdir;
};

const shortenPathValue = (value: string, dir: string): string => {
    const normalized = normalizeDisplayPath(value);
    if (normalized === dir) return '.';
    const prefix = `${dir}/`;
    if (value.startsWith(prefix)) {
        const rest = value.slice(prefix.length);
        return rest.length > 0 ? rest : '.';
    }
    return value;
};

const shortenWordOperand = (word: string, dir: string): string => {
    const eqIndex = word.indexOf('=');
    if (eqIndex > 0) {
        const head = word.slice(0, eqIndex + 1);
        const tail = word.slice(eqIndex + 1);
        return `${head}${shortenPathValue(tail, dir)}`;
    }
    return shortenPathValue(word, dir);
};

const shortenLinePaths = (line: string, dir: string): string => {
    let result = '';
    const length = line.length;
    let index = 0;
    let expectCommand = true;
    let pendingCdTarget = false;
    let stopShortening = false;

    while (index < length) {
        if (stopShortening) {
            result += line.slice(index);
            break;
        }

        const ch = line[index];
        if (isWhitespace(ch)) {
            const start = index;
            while (index < length && isWhitespace(line[index])) index += 1;
            result += line.slice(start, index);
            continue;
        }

        if (ch === '#' && (index === 0 || isWhitespace(line[index - 1]))) {
            result += line.slice(index);
            break;
        }

        if (isOperatorStart(ch)) {
            const next = line[index + 1];
            const op = ((ch === '&' && next === '&') || (ch === '|' && (next === '|' || next === '&')) || (ch === ';' && next === ';'))
                ? line.slice(index, index + 2)
                : ch;
            result += op;
            index += op.length;
            if (pendingCdTarget) {
                pendingCdTarget = false;
                stopShortening = true;
            }
            if (op === '&&' || op === '||' || op === '|&' || op === '|' || op === ';' || op === ';;' || op === '(') {
                expectCommand = true;
            }
            continue;
        }

        if (ch === "'" || ch === '"') {
            const quote = ch;
            const start = index;
            index += 1;
            while (index < length) {
                const curr = line[index];
                if (quote === '"' && curr === '\\' && index + 1 < length) {
                    index += 2;
                    continue;
                }
                index += 1;
                if (curr === quote) break;
            }
            const raw = line.slice(start, index);
            const closed = raw.length >= 2 && raw.endsWith(quote);
            if (closed) {
                const inner = raw.slice(1, -1);
                const shortened = shortenPathValue(inner, dir);
                result += `${quote}${shortened}${quote}`;
            } else {
                result += raw;
            }
            expectCommand = false;
            if (pendingCdTarget) {
                pendingCdTarget = false;
                stopShortening = true;
            }
            continue;
        }

        const start = index;
        while (index < length) {
            const curr = line[index];
            if (curr === '\\' && index + 1 < length) {
                index += 2;
                continue;
            }
            if (isWhitespace(curr) || isOperatorStart(curr) || curr === "'" || curr === '"') {
                break;
            }
            index += 1;
        }

        const word = line.slice(start, index);
        if (expectCommand) {
            if (ENV_ASSIGNMENT.test(word)) {
                result += shortenWordOperand(word, dir);
                continue;
            }
            result += word;
            if (word === 'cd') {
                pendingCdTarget = true;
                expectCommand = false;
            } else {
                expectCommand = COMMAND_WRAPPERS.has(word) || COMMAND_PREFIX_KEYWORDS.has(word);
            }
            continue;
        }

        if (pendingCdTarget) {
            if (word.startsWith('-')) {
                result += word;
                continue;
            }
            const shortened = shortenPathValue(unescapeShellPath(word), dir);
            result += shortened === unescapeShellPath(word) ? word : shortened;
            pendingCdTarget = false;
            stopShortening = true;
            continue;
        }

        result += shortenWordOperand(word, dir);
    }

    return result;
};

export function formatShellCommandPreview(command: string, currentDirectory: string, workdir?: string): string {
    let trimmed = command.trimStart();
    if (!trimmed) return '';

    const effectiveDir = resolveEffectiveDirectory(currentDirectory, workdir);
    if (effectiveDir && effectiveDir !== '/') {
        const cdMatch = LEADING_CD.exec(trimmed);
        if (cdMatch) {
            const rawTarget = cdMatch[1] ?? cdMatch[2] ?? unescapeShellPath(cdMatch[3] ?? '');
            if (normalizeDisplayPath(rawTarget) === effectiveDir) {
                trimmed = cdMatch[4].trimStart();
            }
        }
    }

    const firstLine = trimmed.split('\n')[0] ?? '';
    const formatted = effectiveDir && effectiveDir !== '/'
        ? shortenLinePaths(firstLine, effectiveDir)
        : firstLine;

    return commandPreview(formatted);
}

const pushToken = (tokens: ShellCommandToken[], kind: ShellTokenKind, text: string): void => {
    if (!text) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.kind === kind) {
        prev.text += text;
        return;
    }
    tokens.push({ kind, text });
};

const matchRedirect = (input: string, index: number): string | null => {
    const slice = input.slice(index);
    const fdRedirect = /^(?:\d+>&\d+|\d+>>|\d+>|&>>|&>|>&\d+|<<<|<<|>>|<>)/.exec(slice);
    return fdRedirect ? fdRedirect[0] : null;
};

export function tokenizeShellCommand(command: string): ShellCommandToken[] {
    const tokens: ShellCommandToken[] = [];
    const length = command.length;
    let index = 0;
    let expectCommand = true;
    let expectIn = false;

    while (index < length) {
        const ch = command[index];

        if (isWhitespace(ch)) {
            const start = index;
            while (index < length && isWhitespace(command[index])) index += 1;
            pushToken(tokens, 'plain', command.slice(start, index));
            continue;
        }

        if (ch === '#' && (index === 0 || isWhitespace(command[index - 1]))) {
            pushToken(tokens, 'comment', command.slice(index));
            break;
        }

        const redirect = matchRedirect(command, index);
        if (redirect) {
            pushToken(tokens, 'operator', redirect);
            index += redirect.length;
            continue;
        }

        if (isOperatorStart(ch)) {
            const next = command[index + 1];
            let op = ch;
            if ((ch === '&' && next === '&') || (ch === '|' && (next === '|' || next === '&')) || (ch === ';' && next === ';')) {
                op = command.slice(index, index + 2);
            }
            pushToken(tokens, 'operator', op);
            index += op.length;
            if (op === '&&' || op === '||' || op === '|&' || op === '|' || op === ';' || op === ';;' || op === '(') {
                expectCommand = true;
                expectIn = false;
            }
            continue;
        }

        if (ch === "'" || ch === '"') {
            const quote = ch;
            const start = index;
            index += 1;
            while (index < length) {
                const curr = command[index];
                if (quote === '"' && curr === '\\' && index + 1 < length) {
                    index += 2;
                    continue;
                }
                index += 1;
                if (curr === quote) break;
            }
            pushToken(tokens, 'string', command.slice(start, index));
            expectCommand = false;
            continue;
        }

        if (ch === '$') {
            const start = index;
            index += 1;
            if (index < length && command[index] === '{') {
                index += 1;
                while (index < length && command[index] !== '}') index += 1;
                if (index < length) index += 1;
            } else if (index < length && /[A-Za-z_]/.test(command[index])) {
                while (index < length && /[A-Za-z0-9_]/.test(command[index])) index += 1;
            } else if (index < length && /[0-9?*@#$!-]/.test(command[index])) {
                index += 1;
            }
            pushToken(tokens, 'variable', command.slice(start, index));
            expectCommand = false;
            continue;
        }

        const start = index;
        while (index < length) {
            const curr = command[index];
            if (curr === '\\' && index + 1 < length) {
                index += 2;
                continue;
            }
            if (isWhitespace(curr) || isOperatorStart(curr) || curr === "'" || curr === '"' || curr === '$') {
                break;
            }
            index += 1;
        }

        const word = command.slice(start, index);
        if (expectCommand) {
            const envMatch = ENV_ASSIGNMENT.exec(word);
            if (envMatch) {
                pushToken(tokens, 'variable', envMatch[1]);
                pushToken(tokens, 'plain', envMatch[2]);
                continue;
            }

            if (SHELL_KEYWORDS.has(word)) {
                pushToken(tokens, 'keyword', word);
                expectCommand = COMMAND_PREFIX_KEYWORDS.has(word);
                if (word === 'for' || word === 'case') expectIn = true;
                continue;
            }

            pushToken(tokens, 'command', word);
            expectCommand = COMMAND_WRAPPERS.has(word);
            continue;
        }

        if (expectIn && word === 'in') {
            pushToken(tokens, 'keyword', word);
            expectIn = false;
            continue;
        }

        if (word.startsWith('-') && word.length > 1) {
            pushToken(tokens, 'flag', word);
            continue;
        }

        pushToken(tokens, 'plain', word);
    }

    return tokens;
}
