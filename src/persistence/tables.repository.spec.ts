import { beforeEach, describe, expect, it } from 'vitest';
import { TablesRepository } from './tables.repository.js';
import { inMemoryDatabase, tableRow } from './testing.js';

describe('TablesRepository', () => {
  let repository: TablesRepository;

  beforeEach(() => {
    repository = new TablesRepository(inMemoryDatabase());
  });

  it('salva a mesa com status ativo e data de criação', () => {
    const row = repository.insert(tableRow());

    expect(row).toMatchObject({ id: 1, status: 'active', worldTitle: 'Crônicas do Norte' });
    expect(row.createdAt).toBeInstanceOf(Date);
    expect(repository.findByWorld('vampire', 'cronicas')).toEqual(row);
  });

  it('separa as mesas por servidor', () => {
    repository.insert(tableRow());
    repository.insert(tableRow({ guildId: 'guild-2', instanceId: 'wildlands' }));

    expect(repository.listByGuild('guild-1').map((t) => t.instanceId)).toEqual(['vampire']);
  });

  it('não deixa o mesmo mundo em duas mesas', () => {
    repository.insert(tableRow());

    expect(() => repository.insert(tableRow({ guildId: 'guild-2' }))).toThrow(/UNIQUE/);
  });

  it('aceita mundos com o mesmo ID em instâncias diferentes', () => {
    repository.insert(tableRow());

    expect(() => repository.insert(tableRow({ instanceId: 'wildlands' }))).not.toThrow();
  });

  it('apaga a mesa pelo id', () => {
    const row = repository.insert(tableRow());
    repository.delete(row.id);

    expect(repository.findById(row.id)).toBeUndefined();
  });

  it('suspende e reativa só as mesas do servidor', () => {
    repository.insert(tableRow());
    repository.insert(tableRow({ instanceId: 'wildlands' }));
    const other = repository.insert(tableRow({ guildId: 'guild-2', instanceId: 'outra' }));

    expect(repository.setGuildStatus('guild-1', 'suspended')).toBe(2);
    expect(repository.setGuildStatus('guild-1', 'suspended')).toBe(0);
    expect(repository.listByGuild('guild-1').map((t) => t.status)).toEqual([
      'suspended',
      'suspended',
    ]);
    expect(repository.findById(other.id)?.status).toBe('active');
  });
});
