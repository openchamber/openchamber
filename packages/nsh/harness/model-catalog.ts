export function fixtureCatalog<T extends { id: string; models: readonly { id: string }[] }>(providers: readonly T[]) {
  return providers.map((provider) => ({
    ...provider,
    models: provider.models.map((model) => ({
      modelID: model.id,
      cost: [],
      capabilities: { tools: true, input: ["text"], output: ["text"] },
      limit: { context: 128000, output: 8192 },
      ...model,
    })),
  }));
}
