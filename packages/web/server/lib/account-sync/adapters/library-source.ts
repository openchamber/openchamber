const repoPath = '[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)+';
const host = '[A-Za-z0-9.-]+(?::[0-9]+)?';
const repoSource = new RegExp(`^(?:https://${host}/|git@[A-Za-z0-9.-]+:)?${repoPath}(?:#[A-Za-z0-9._/-]+)?$`);

export const isPortableRepoSource = (source: string) => repoSource.test(source) && !source.includes('..');
