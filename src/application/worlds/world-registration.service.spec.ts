import { beforeEach, describe, expect, it } from 'vitest';
import type { FoundryInstanceConfig } from '../../config/instances.js';
import { FakeFoundryClient } from '../../foundry/fake/fake-foundry-client.js';
import { sampleWorld } from '../../foundry/fake/sample-world.js';
import type { FoundryConnections } from '../../foundry/foundry-connections.js';
import { TablesRepository } from '../../persistence/tables.repository.js';
import { inMemoryDatabase } from '../../persistence/testing.js';
import { GenericAdapter } from '../../systems/core/generic-adapter.js';
import { SystemRegistry } from '../../systems/core/system-registry.js';
import { WorldRegistrationService, type TableResources } from './world-registration.service.js';

const GUILD = '100';
const GM = '200';

const RESOURCES: TableResources = {
  categoryId: 'c',
  tableChannelId: 'm',
  charactersChannelId: 'p',
  gmChannelId: 'g',
  playerRoleId: 'rj',
  gmRoleId: 'rm',
};

function instance(
  id: string,
  overrides: Partial<FoundryInstanceConfig> = {},
): FoundryInstanceConfig {
  return {
    id,
    url: `http://${id}:30000`,
    usuario: 'Waystone',
    senhaEnv: 'SENHA',
    servidores: [GUILD],
    mestres: [GM],
    ...overrides,
  };
}

describe('WorldRegistrationService', () => {
  let clients: Record<string, FakeFoundryClient>;
  let tables: TablesRepository;
  let service: WorldRegistrationService;

  beforeEach(() => {
    const closed = new FakeFoundryClient();
    // o mundo simulado está sempre aberto; aqui ele aparece fechado
    closed.getStatus = () => Promise.resolve({ online: false });
    clients = {
      vampire: new FakeFoundryClient({ ...sampleWorld(), systemId: 'wod5e' }),
      wildlands: new FakeFoundryClient(),
      fechada: closed,
    };
    const instances = [
      instance('vampire'),
      instance('wildlands'),
      instance('fechada'),
      instance('outro-servidor', { servidores: ['999'] }),
      instance('outro-mestre', { mestres: ['999'] }),
    ];
    const connections = {
      instances: () => instances,
      client: (id: string) => clients[id],
    } as unknown as FoundryConnections;
    tables = new TablesRepository(inMemoryDatabase());
    const systems = new SystemRegistry(new Map([['wod5e', (f) => new GenericAdapter(f, 'wod5e')]]));
    service = new WorldRegistrationService(connections, systems, tables);
  });

  it('só lista instâncias autorizadas para o servidor e o mestre', () => {
    expect(service.authorizedInstances(GUILD, GM).map((i) => i.id)).toEqual([
      'vampire',
      'wildlands',
      'fechada',
    ]);
    expect(service.authorizedInstances(GUILD, '999')).toEqual([
      expect.objectContaining({ id: 'outro-mestre' }),
    ]);
  });

  it('resume as instâncias do mestre, com os servidores e as mesas de cada um', () => {
    tables.insert({
      guildId: GUILD,
      instanceId: 'vampire',
      worldId: 'cronicas',
      worldTitle: 'Crônicas',
      systemId: 'wod5e',
      createdBy: GM,
      ...RESOURCES,
    });

    const overview = service.overview(GM);

    expect(overview.map((i) => i.instanceId)).toEqual([
      'vampire',
      'wildlands',
      'fechada',
      'outro-servidor',
    ]);
    expect(overview[0]?.servers).toEqual([
      { guildId: GUILD, tables: [{ worldTitle: 'Crônicas', status: 'active' }] },
    ]);
    expect(overview[3]?.servers).toEqual([{ guildId: '999', tables: [] }]);
    expect(service.overview('ninguem')).toEqual([]);
  });

  it('mostra o mundo ativo e o nível de suporte do sistema', async () => {
    await expect(service.preview(GUILD, GM, 'vampire')).resolves.toEqual({
      instanceId: 'vampire',
      worldId: 'mundo-de-teste',
      worldTitle: 'Mundo de Teste',
      systemId: 'wod5e',
      supportLevel: 'specialization',
    });
    await expect(service.preview(GUILD, GM, 'wildlands')).resolves.toMatchObject({
      supportLevel: 'generic',
    });
  });

  it('recusa instâncias fora da autorização', async () => {
    await expect(service.preview(GUILD, GM, 'outro-servidor')).rejects.toThrow(/não pode/);
    await expect(service.preview(GUILD, GM, 'outro-mestre')).rejects.toThrow(/não pode/);
    await expect(service.preview(GUILD, GM, 'nao-existe')).rejects.toThrow(/não pode/);
  });

  it('pede um mundo ativo', async () => {
    await expect(service.preview(GUILD, GM, 'fechada')).rejects.toThrow(/Nenhum mundo ativo/);
  });

  it('salva a mesa e impede cadastrar o mesmo mundo de novo', async () => {
    const preview = await service.confirm(GUILD, GM, 'vampire', 'mundo-de-teste');
    const row = service.save(GUILD, GM, preview, RESOURCES);

    expect(row).toMatchObject({ guildId: GUILD, instanceId: 'vampire', gmRoleId: 'rm' });
    await expect(service.preview(GUILD, GM, 'vampire')).rejects.toThrow(/neste servidor/);
    expect(() => service.save(GUILD, GM, preview, RESOURCES)).toThrow(/já está cadastrado/);
  });

  it('avisa quando o mundo está em outro servidor', async () => {
    tables.insert({
      guildId: '999',
      instanceId: 'vampire',
      worldId: 'mundo-de-teste',
      worldTitle: 'x',
      systemId: 'wod5e',
      createdBy: '1',
      ...RESOURCES,
    });

    await expect(service.preview(GUILD, GM, 'vampire')).rejects.toThrow(/outro servidor/);
  });

  it('recusa a confirmação se o mundo ativo mudou', async () => {
    await expect(service.confirm(GUILD, GM, 'vampire', 'mundo-antigo')).rejects.toThrow(
      /mundo ativo mudou/,
    );
  });
});
