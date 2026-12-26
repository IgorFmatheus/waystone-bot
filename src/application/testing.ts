import { FakeFoundryClient } from '../foundry/fake/fake-foundry-client.js';
import { sampleWorld } from '../foundry/fake/sample-world.js';
import type { FoundryConnections } from '../foundry/foundry-connections.js';
import { AuditRepository } from '../persistence/audit.repository.js';
import { CharacterThreadsRepository } from '../persistence/character-threads.repository.js';
import { LinksRepository } from '../persistence/links.repository.js';
import { SheetCacheRepository } from '../persistence/sheet-cache.repository.js';
import { TablesRepository } from '../persistence/tables.repository.js';
import { inMemoryDatabase, tableRow } from '../persistence/testing.js';
import { SystemRegistry } from '../systems/core/system-registry.js';
import { CharacterService } from './characters/character.service.js';

/**
 * Mesa de teste com o mundo simulado: Ana (Helena) já vinculada e ativa. Devolve o que os
 * serviços da aplicação precisam.
 */
export function tableWithAna(rng?: (faces: number) => number) {
  const world = sampleWorld();
  const client = new FakeFoundryClient(world, rng);
  const connections = { client: () => client } as unknown as FoundryConnections;
  const database = inMemoryDatabase();
  const links = new LinksRepository(database);
  const threads = new CharacterThreadsRepository(database);
  const audit = new AuditRepository(database);
  const table = new TablesRepository(database).insert(
    tableRow({ systemId: 'waystone-fake', worldId: 'mundo-de-teste' }),
  );
  links.insert({
    tableId: table.id,
    discordUserId: 'ana',
    foundryUserId: 'user-ana',
    foundryUserName: 'Ana',
    initiatedBy: 'gm',
    status: 'active',
  });
  const characters = new CharacterService(
    connections,
    new SystemRegistry(),
    threads,
    links,
    new SheetCacheRepository(database),
  );
  return { world, client, table, links, threads, audit, characters };
}
