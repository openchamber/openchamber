import fs from 'fs/promises';
import path from 'path';

const PATH_FORMAT_FLAG = '--path-format=absolute';

export const GIT_DIR_ARGS = ['rev-parse', PATH_FORMAT_FLAG, '--git-dir'];
export const GIT_COMMON_DIR_ARGS = ['rev-parse', PATH_FORMAT_FLAG, '--git-common-dir'];

export const readSinglePathAnswer = (output: string) => {
  const echoedFlagOfGitBefore231 = output.match(/^--path-format=absolute\r?\n/);
  const answer = echoedFlagOfGitBefore231 ? output.slice(echoedFlagOfGitBefore231[0].length) : output;
  return answer.replace(/\r?\n$/, '');
};

export const isLinkedWorktreeAnswer = (physicalDirectory: string, gitDirOutput: string, commonDirOutput: string) =>
  path.resolve(physicalDirectory, readSinglePathAnswer(gitDirOutput)) !== path.resolve(physicalDirectory, readSinglePathAnswer(commonDirOutput));

export const readIsLinkedWorktree = async (directory: string, runGitOrThrow: (args: string[]) => Promise<string>) => {
  const [gitDirOutput, commonDirOutput] = await Promise.all([
    runGitOrThrow(GIT_DIR_ARGS),
    runGitOrThrow(GIT_COMMON_DIR_ARGS),
  ]);
  const bothAbsolute = [gitDirOutput, commonDirOutput].every((output) => path.isAbsolute(readSinglePathAnswer(output)));
  const physicalDirectory = bothAbsolute ? directory : await fs.realpath(directory);
  return isLinkedWorktreeAnswer(physicalDirectory, gitDirOutput, commonDirOutput);
};
