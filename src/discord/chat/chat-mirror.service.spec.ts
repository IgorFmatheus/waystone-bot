import type { APIEmbed, Client } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CharacterService } from '../../application/characters/character.service.js';
import { FakeFoundryClient } from '../../foundry/fake/fake-foundry-client.js';
import type { ChatMessageData } from '../../foundry/foundry-client.js';
import type { FoundryConnections } from '../../foundry/foundry-connections.js';
import { CharacterThreadsRepository } from '../../persistence/character-threads.repository.js';
import { MirroredMessagesRepository } from '../../persistence/mirrored-messages.repository.js';
import type { TableRow } from '../../persistence/schema.js';
import { TablesRepository } from '../../persistence/tables.repository.js';
import { inMemoryDatabase, tableRow } from '../../persistence/testing.js';
import { GenericAdapter } from '../../systems/core/generic-adapter.js';
import { ChatMirrorService } from './chat-mirror.service.js';

interface Sent {
  channelId: string;
  id: string;
  embed: APIEmbed;
}

function message(overrides: Partial<ChatMessageData> = {}): ChatMessageData {
  return {
    id: 'm1',
    authorId: 'gamemaster',
    speakerAlias: 'Goblin',
    mode: 'publicroll',
    whisper: [],
    content: '<p>Ataca com a <strong>adaga</strong>.</p>',
    rolls: [],
    fromBot: false,
    ...overrides,
  };
}

describe('ChatMirrorService', () => {
  let table: TableRow;
  let threads: CharacterThreadsRepository;
  let mirrored: MirroredMessagesRepository;
  let service: ChatMirrorService;
  let foundry: FakeFoundryClient;
  let messages: Map<string, Sent>;

  beforeEach(() => {
    const database = inMemoryDatabase();
    table = new TablesRepository(database).insert(
      tableRow({ systemId: 'waystone-fake', worldId: 'mundo-de-teste', instanceId: 'fake' }),
    );
    threads = new CharacterThreadsRepository(database);
    mirrored = new MirroredMessagesRepository(database);
    foundry = new FakeFoundryClient();
    messages = new Map();
    let next = 0;
    const channel = (channelId: string) => ({
      isSendable: () => true,
      isTextBased: () => true,
      send: ({ embeds }: { embeds: { toJSON: () => APIEmbed }[] }) => {
        const id = `d${String(++next)}`;
        messages.set(id, { channelId, id, embed: embeds[0]?.toJSON() ?? {} });
        return Promise.resolve({ id });
      },
      messages: {
        edit: (id: string, { embeds }: { embeds: { toJSON: () => APIEmbed }[] }) => {
          const sent = messages.get(id);
          if (sent) sent.embed = embeds[0]?.toJSON() ?? {};
          return Promise.resolve();
        },
        delete: (id: string) => Promise.resolve(messages.delete(id)),
      },
    });
    const guild = { channels: { fetch: (id: string) => Promise.resolve(channel(id)) } };
    const client = {
      guilds: { cache: { get: (id: string) => (id === table.guildId ? guild : undefined) } },
    } as unknown as Client;
    const connections = {
      instanceIds: () => ['fake'],
      client: () => foundry,
    } as unknown as FoundryConnections;
    const characters = {
      adapter: () => new GenericAdapter(foundry, 'waystone-fake'),
    } as unknown as CharacterService;
    service = new ChatMirrorService(
      connections,
      characters,
      new TablesRepository(database),
      threads,
      mirrored,
      client,
    );
  });

  const sent = () => [...messages.values()];

  it('publica a narração do mestre em #mesa, como texto sem HTML', async () => {
    await service.created('fake', message());

    expect(sent()).toEqual([
      {
        channelId: 'mesa',
        id: 'd1',
        embed: expect.objectContaining({
          author: { name: 'Goblin' },
          description: 'Ataca com a adaga.',
        }) as unknown,
      },
    ]);
  });

  it('manda a rolagem privada de um jogador ao tópico dele e a #mestre', async () => {
    threads.insert({ tableId: table.id, actorId: 'helena', actorName: 'Helena', threadId: 't1' });

    await service.created(
      'fake',
      message({
        authorId: 'user-ana',
        speakerActorId: 'helena',
        speakerAlias: 'Helena',
        mode: 'gmroll',
        whisper: ['gamemaster'],
        content: '17',
        rolls: [{ formula: '1d20 + 3', total: 17, dice: [] }],
      }),
    );

    expect(sent().map((m) => m.channelId)).toEqual(['t1', 'mestre']);
    expect(sent()[0]?.embed).toMatchObject({
      description: '**1d20 + 3** = **17**',
      footer: { text: 'Privada' },
    });
  });

  it('não repete o que o próprio bot publicou nem espelha mundos sem mesa', async () => {
    await service.created('fake', message({ fromBot: true }));
    foundry.setOnline(false);
    await service.created('fake', message());

    expect(sent()).toEqual([]);
  });

  it('edita e apaga as cópias quando o Foundry edita e apaga a original', async () => {
    await service.created('fake', message());

    await service.updated('fake', message({ content: '<p>Erra o golpe.</p>' }));
    expect(sent()[0]?.embed.description).toBe('Erra o golpe.');

    await service.deleted('fake', 'm1');
    expect(sent()).toEqual([]);
    expect(mirrored.listByFoundryMessage(table.id, 'm1')).toEqual([]);
  });
});
