type Factory = typeof import('../../../contracts/lib/git/ssh-passphrases.js').createSshPassphraseStore;
const integrationID = 'openchamber-git-ssh';
export const createSshPassphraseStore: Factory = source => {
  const find = async (id: string) => (await source.list()).find(item => item.integrationID === integrationID && item.id === id);
  return {
    async create(id, key) {
      await source.create({ id, integrationID, label: 'Git SSH key', value: { type: 'key', key }, activate: false });
    },
    async read(id) {
      const entry = await find(id);
      return entry?.value.type === 'key' ? entry.value.key : null;
    },
    async remove(id) { if (await find(id)) await source.remove(id); },
  };
};
