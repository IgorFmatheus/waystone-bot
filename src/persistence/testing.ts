import { openDatabase } from './database.js';
import type { DatabaseService } from './database.service.js';
import type { NewTableRow } from './schema.js';

/** Banco em memória com as migrações aplicadas, para testes. */
export function inMemoryDatabase(): DatabaseService {
  const { db, close } = openDatabase(':memory:');
  return { db, onModuleDestroy: close } as DatabaseService;
}

/** Mesa de exemplo, com valores trocáveis. */
export function tableRow(overrides: Partial<NewTableRow> = {}): NewTableRow {
  return {
    guildId: 'guild-1',
    instanceId: 'vampire',
    worldId: 'cronicas',
    worldTitle: 'Crônicas do Norte',
    systemId: 'wod5e',
    categoryId: 'cat',
    tableChannelId: 'mesa',
    charactersChannelId: 'personagens',
    gmChannelId: 'mestre',
    playerRoleId: 'role-jogador',
    gmRoleId: 'role-mestre',
    createdBy: 'user-1',
    ...overrides,
  };
}
