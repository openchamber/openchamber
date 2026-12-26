const GIT_READ = /\bgit(?:\s+(?:-[Cc]|--(?:git-dir|work-tree|namespace|config-env))\s+\S+|\s+-(?!-?(?:[Cc]|git-dir|work-tree|namespace|config-env)\s)[\w-]+(?:=\S+)?)*\s+(?:status|diff|log|show|blame|grep|ls-files|rev-parse|rev-list|merge-base|cat-file|describe|shortlog)\b/g;
const GH_FLAGS = String.raw`(?:\s+-\S+(?:\s+[^\s-]\S*)?)*\s+`;
const GIT_ACTION = new RegExp(String.raw`\bgit\b|\bgh${GH_FLAGS}(?:co\b|pr${GH_FLAGS}(?:checkout|co|merge)\b|repo${GH_FLAGS}sync\b)`);

export const mayRunGitAction = (command: string): boolean => GIT_ACTION.test(command.replace(GIT_READ, ''));
