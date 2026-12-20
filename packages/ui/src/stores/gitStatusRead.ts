export type StatusReadOutcome = { changed: boolean; failure?: { error: unknown } };

export const answerStatusRead = async (read: Promise<StatusReadOutcome>, throwOnError = false): Promise<boolean> => {
  const { changed, failure } = await read;
  if (failure && throwOnError) throw failure.error;
  return changed;
};
