const GIT_READ = /\bgit(?:\s+-[Cc]\s+\S+|\s+--?(?![Cc]\s)[\w-]+(?:=\S+)?)*\s+(?:status|diff|log|show|blame|grep|ls-files|rev-parse|rev-list|merge-base|cat-file|describe|shortlog)\b/g;
const GIT_ACTION = /\bgit\b|\bgh\s+(?:pr\s+(?:checkout|merge)|repo\s+sync)\b/;

export const mayRunGitAction = (command: string): boolean => GIT_ACTION.test(command.replace(GIT_READ, ''));
