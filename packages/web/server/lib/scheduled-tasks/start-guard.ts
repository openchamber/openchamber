export type MayStart = () => Promise<boolean>;

export const assertMayStart = async (mayStart: MayStart | undefined) => {
  if (mayStart && !await mayStart()) throw new Error('This run was refused before it started');
};
