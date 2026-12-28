import { hashUiPassword, normalizeUiPassword } from '../../server/lib/ui-auth/ui-password-hash.js';
import { EXIT_CODE, TunnelCliError } from './cli-errors.js';
import {
  canPrompt,
  cancel,
  isCancel,
  isJsonMode,
  password as promptPassword,
  printJson,
} from '../cli-output.js';
import type { CliOptions } from './cli-args.js';

const readStdinText = async () => {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString('utf8');
};

const showHashPasswordHelp = () => {
  console.log(`
 Hash UI Password

USAGE:
  openchamber hash-password [OPTIONS]

Create a salted scrypt hash for --ui-password, OPENCHAMBER_UI_PASSWORD or
OPENCHAMBER_UI_PASSWORD_FILE. Without --ui-password, the command prompts on a
terminal or reads from stdin when piped.

OPTIONS:
  --ui-password <password>  Hash this password instead of prompting
  --json                    Output {"status":"ok","hash":"..."}
  -q, --quiet               Print only the hash
  -h, --help                Show help

EXAMPLES:
  openchamber hash-password
  openchamber hash-password --ui-password be-creative-here
  printf '%s' 'be-creative-here' | openchamber hash-password
`);
};

const hashPasswordCommand = async (options: Partial<CliOptions>): Promise<void> => {
  let input = options.explicitUiPassword ? options.uiPassword : undefined;
  if (input === undefined) {
    if (canPrompt(options)) {
      const answer = await promptPassword({ message: 'UI password to hash' });
      if (isCancel(answer)) {
        cancel('Cancelled.');
        process.exitCode = 130;
        return;
      }
      input = answer;
    } else if (!process.stdin.isTTY) {
      input = await readStdinText();
    }
  }
  if (!normalizeUiPassword(input)) {
    throw new TunnelCliError(
      'Provide a non-empty password with `--ui-password <password>` or stdin.',
      EXIT_CODE.USAGE_ERROR,
    );
  }
  const hash = hashUiPassword(input ?? '');
  if (isJsonMode(options)) {
    printJson({ hash });
    return;
  }
  process.stdout.write(`${hash}\n`);
};

export { hashPasswordCommand, showHashPasswordHelp };
