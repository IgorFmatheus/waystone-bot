import { beforeEach, describe, expect, it } from 'vitest';
import type { FoundryInstanceConfig } from '../../config/instances.js';
import type { FoundryConnections } from '../../foundry/foundry-connections.js';
import { TablesRepository } from '../../persistence/tables.repository.js';
import { inMemoryDatabase, tableRow } from '../../persistence/testing.js';
import { TableAdminService, type Requester } from './table-admin.service.js';

const GUILD = '100';
const GM = '200';

const gm: Requester = { guildId: GUILD, userId: GM, isServerAdmin: false };
const admin: Requester = { guildId: GUILD, userId: '300', isServerAdmin: true };
const stranger: Requester = { guildId: GUILD, userId: '999', isServerAdmin: false };

function instance(id: string): FoundryInstanceConfig {
  return {
    id,
    url: `http://${id}:30000`,
    usuario: 'Waystone',
    senhaEnv: 'SENHA',
    servidores: [GUILD],
    mestres: [GM],
  };
}

describe('TableAdminService', () => {
  let tables: TablesRepository;
  let service: TableAdminService;

  beforeEach(() => {
    tables = new TablesRepository(inMemoryDatabase());
    const connections = {
      instances: () => [instance('vampire'), instance('wildlands')],
    } as unknown as FoundryConnections;
    service = new TableAdminService(connections, tables);
  });

  it('lista para o mestre só as mesas das instâncias dele', () => {
    tables.insert(tableRow({ guildId: GUILD, instanceId: 'vampire' }));
    tables.insert(tableRow({ guildId: GUILD, instanceId: 'removida-do-yaml' }));
    tables.insert(tableRow({ guildId: '999', instanceId: 'wildlands' }));

    expect(service.removableTables(gm).map((t) => t.instanceId)).toEqual(['vampire']);
    expect(service.removableTables(admin).map((t) => t.instanceId)).toEqual([
      'vampire',
      'removida-do-yaml',
    ]);
    expect(service.removableTables(stranger)).toEqual([]);
  });

  it('remove a mesa depois de conferir a permissão', () => {
    const table = tables.insert(tableRow({ guildId: GUILD, instanceId: 'vampire' }));

    expect(() => service.findForRemoval(stranger, table.id)).toThrow(/Só o mestre/);
    service.remove(service.findForRemoval(gm, table.id));

    expect(tables.findById(table.id)).toBeUndefined();
  });

  it('não encontra mesas de outro servidor', () => {
    const table = tables.insert(tableRow({ guildId: '999', instanceId: 'vampire' }));

    expect(() => service.findForRemoval(admin, table.id)).toThrow(/não encontrada/);
    expect(() => service.findForRemoval(admin, 12345)).toThrow(/não encontrada/);
  });

  it('suspende e reativa as mesas quando o bot sai e volta', () => {
    const table = tables.insert(tableRow({ guildId: GUILD, instanceId: 'vampire' }));

    expect(service.suspendGuild(GUILD)).toBe(1);
    expect(tables.findById(table.id)?.status).toBe('suspended');
    expect(service.resumeGuild(GUILD)).toBe(1);
    expect(tables.findById(table.id)?.status).toBe('active');
  });
});
