export const MEMORY_ONLY_PARAMETER_NAMES = ['body', 'scope', 'memoryId', 'type'];
export const MEMORY_PARAMETER_NAMES = [...MEMORY_ONLY_PARAMETER_NAMES, 'title'];
export const MEMORY_PARAMETER_OVERRIDES = {
  title: {
    type: 'string',
    description: 'As the session index spells it; prefer it over memoryId for an entry you can see. On save: at most 60 characters, no date (the store keeps dates)',
  },
  scope: {
    type: 'string',
    enum: ['global', 'user', 'project', 'both'],
    description: 'global (or user): about the user, every project. project: this codebase. Required for save and delete; read and list search both when omitted',
  },
};
