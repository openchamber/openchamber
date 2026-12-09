export const parsePluginRegistrySpecs = (url: URL): string[] => {
  const exact = url.searchParams.getAll('spec');
  if (exact.length > 0) return exact;

  const legacy = url.searchParams.get('specs') || '';
  return legacy ? legacy.split(',').map((spec) => spec.trim()).filter(Boolean) : [];
};
