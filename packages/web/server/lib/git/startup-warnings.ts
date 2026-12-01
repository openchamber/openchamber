const isWarningLine = (line: string | undefined) => line !== undefined && /^warning: /i.test(line);
const isContinuationLine = (line: string | undefined) => line !== undefined && /^\s/.test(line);

export const stripGitStartupWarnings = (stderr: string) => {
  const lines = stderr.trim().split(/\r?\n/);
  let index = 0;
  while (isWarningLine(lines[index])) {
    index += 1;
    while (isContinuationLine(lines[index])) index += 1;
  }
  return lines.slice(index).join('\n');
};
