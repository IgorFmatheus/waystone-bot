import {
  PermissionFlagsBits as P,
  PermissionsBitField,
  type OverwriteResolvable,
} from 'discord.js';
import { describe, expect, it } from 'vitest';
import { BOT_PERMISSIONS, roleNames, worldLayout } from './world-layout.js';

const ids = {
  everyoneRoleId: 'everyone',
  botUserId: 'bot',
  playerRoleId: 'player',
  gmRoleId: 'gm',
};

function overwrite(list: OverwriteResolvable[], id: string) {
  const found = list.find((o) => 'id' in o && o.id === id) as
    { allow?: bigint[]; deny?: bigint[] } | undefined;
  return { allow: found?.allow ?? [], deny: found?.deny ?? [] };
}

function channel(key: string) {
  const spec = worldLayout(ids).channels.find((c) => c.key === key);
  if (!spec) throw new Error(key);
  return spec.permissionOverwrites;
}

describe('worldLayout', () => {
  it('esconde a categoria de quem não é da mesa', () => {
    const { category } = worldLayout(ids);

    expect(overwrite(category, 'everyone').deny).toContain(P.ViewChannel);
    expect(overwrite(category, 'player').allow).toContain(P.ViewChannel);
    expect(overwrite(category, 'gm').allow).toContain(P.ViewChannel);
    expect(overwrite(category, 'bot').allow).toContain(P.ManageThreads);
  });

  it('cria os três canais da arquitetura', () => {
    expect(worldLayout(ids).channels.map((c) => c.name)).toEqual(['mesa', 'personagens', 'mestre']);
  });

  it('deixa os jogadores falarem em #personagens só pelos tópicos', () => {
    const player = overwrite(channel('characters'), 'player');

    expect(player.allow).toEqual(expect.arrayContaining([P.ViewChannel, P.SendMessagesInThreads]));
    expect(player.deny).toEqual(expect.arrayContaining([P.SendMessages, P.CreatePrivateThreads]));
  });

  it('esconde #mestre dos jogadores', () => {
    expect(overwrite(channel('gm'), 'player').deny).toContain(P.ViewChannel);
    expect(overwrite(channel('gm'), 'gm').allow).toContain(P.ViewChannel);
  });

  it('dá ao mestre acesso a todos os tópicos privados', () => {
    expect(overwrite(channel('characters'), 'gm').allow).toContain(P.ManageThreads);
  });

  it('não concede ManageRoles dentro dos canais', () => {
    expect(overwrite(worldLayout(ids).category, 'bot').allow).not.toContain(P.ManageRoles);
  });
});

describe('roleNames', () => {
  it('cabe no limite de 100 caracteres do Discord', () => {
    const { player, gm } = roleNames('x'.repeat(200));

    expect(player.length).toBeLessThanOrEqual(100);
    expect(gm.length).toBeLessThanOrEqual(100);
    expect(roleNames('Crônicas').gm).toBe('Crônicas · Mestre');
  });
});

describe('BOT_PERMISSIONS', () => {
  it('bate com o número de permissões do link de convite no README', () => {
    expect(new PermissionsBitField(BOT_PERMISSIONS).bitfield).toBe(361045814288n);
  });
});
