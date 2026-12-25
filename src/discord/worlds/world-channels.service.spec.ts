import { ChannelType, type Guild } from 'discord.js';
import { describe, expect, it } from 'vitest';
import type { WorldPreview } from '../../application/worlds/world-registration.service.js';
import { tableRow } from '../../persistence/testing.js';
import type { TableRow } from '../../persistence/schema.js';
import { WorldChannelsService } from './world-channels.service.js';

const PREVIEW: WorldPreview = {
  instanceId: 'vampire',
  worldId: 'cronicas',
  worldTitle: 'Crônicas do Norte',
  systemId: 'wod5e',
  supportLevel: 'generic',
};

/** Servidor falso que registra o que foi criado e apagado. */
function fakeGuild(
  options: { failOnChannel?: string; missing?: string[]; missingRole?: string } = {},
) {
  const log: string[] = [];
  let next = 0;
  const item = (label: string) => {
    const id = `${label}-${++next}`;
    log.push(`create ${id}`);
    return { id, delete: () => Promise.resolve(log.push(`delete ${id}`)) };
  };
  const roles: string[] = [];
  const guild = {
    client: { user: { id: 'bot' } },
    roles: {
      everyone: { id: 'everyone' },
      create: ({ name }: { name: string }) => Promise.resolve(item(`role:${name}`)),
      delete: (id: string) =>
        id === options.missingRole
          ? Promise.reject(new Error('Unknown Role'))
          : Promise.resolve(log.push(`delete ${id}`)),
    },
    channels: {
      create: ({ name, type }: { name: string; type: ChannelType }) => {
        if (name === options.failOnChannel) return Promise.reject(new Error('sem permissão'));
        return Promise.resolve(item(type === ChannelType.GuildCategory ? 'category' : name));
      },
      delete: (id: string) => Promise.resolve(log.push(`delete ${id}`)),
      edit: (id: string, { name }: { name: string }) =>
        Promise.resolve(log.push(`rename ${id} ${name}`)),
    },
    members: {
      me: { permissions: { missing: () => options.missing ?? [] } },
      fetch: () => Promise.resolve({ roles: { add: (r: { id: string }) => roles.push(r.id) } }),
    },
  };
  return { guild: guild as unknown as Guild, log, roles };
}

describe('WorldChannelsService', () => {
  const service = new WorldChannelsService();

  it('cria cargos, categoria e canais e dá o cargo de mestre', async () => {
    const { guild, roles } = fakeGuild();

    const resources = await service.create(guild, PREVIEW, 'gm-user');

    expect(resources).toEqual({
      gmRoleId: 'role:Crônicas do Norte · Mestre-1',
      playerRoleId: 'role:Crônicas do Norte · Jogador-2',
      categoryId: 'category-3',
      tableChannelId: 'mesa-4',
      charactersChannelId: 'personagens-5',
      gmChannelId: 'mestre-6',
    });
    expect(roles).toEqual([resources.gmRoleId]);
  });

  it('desfaz o que criou se algo falhar no meio', async () => {
    const { guild, log } = fakeGuild({ failOnChannel: 'mestre' });

    await expect(service.create(guild, PREVIEW, 'gm-user')).rejects.toThrow('sem permissão');
    expect(log.filter((l) => l.startsWith('delete'))).toEqual([
      'delete personagens-5',
      'delete mesa-4',
      'delete category-3',
      'delete role:Crônicas do Norte · Jogador-2',
      'delete role:Crônicas do Norte · Mestre-1',
    ]);
  });

  it('lista as permissões que faltam ao bot', () => {
    const { guild } = fakeGuild({ missing: ['ManageRoles', 'ManageChannels'] });

    expect(() => {
      service.assertBotPermissions(guild);
    }).toThrow('ManageRoles, ManageChannels');
  });

  it('arquiva a mesa: apaga os cargos e renomeia a categoria', async () => {
    const { guild, log } = fakeGuild({ missingRole: 'role-jogador' });
    const table = { ...tableRow(), id: 1, status: 'active', createdAt: new Date() } as TableRow;

    await service.archive(guild, table);

    expect(log).toEqual(['delete role-mestre', 'rename cat Crônicas do Norte · arquivada']);
  });
});
