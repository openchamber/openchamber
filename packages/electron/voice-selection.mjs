const recognitionModels = new Set([
  'parakeet-uk-v3-int8',
  'parakeet-tdt-0.6b-v3-Q8_0',
  'whisper-large-v3-turbo-Q8_0',
]);

export async function saveVoiceSelection(args, mutateSettingsRoot) {
  if (!args || Object.keys(args).length !== 1) throw new Error('Unknown local voice setting');
  if (typeof args.dictationEnabled === 'boolean') {
    await mutateSettingsRoot(root => { root.dictationEnabled = args.dictationEnabled; });
  } else if (recognitionModels.has(args.sttLocalModel)) {
    await mutateSettingsRoot(root => { root.sttLocalModel = args.sttLocalModel; });
  } else throw new Error('Unknown local voice setting');
  return { ok: true };
}
