import { firstValueFrom, take, toArray } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ActorNotFoundError } from '../foundry-client.js';
import { FakeFoundryClient } from './fake-foundry-client.js';

describe('FakeFoundryClient', () => {
  it('informa o mundo e o sistema simulados', async () => {
    await expect(new FakeFoundryClient().getStatus()).resolves.toMatchObject({
      online: true,
      systemId: 'waystone-fake',
    });
  });

  it('devolve cópias, sem expor o estado interno', async () => {
    const client = new FakeFoundryClient();
    const actor = await client.getActor('helena');
    actor.name = 'Outra';

    await expect(client.getActor('helena')).resolves.toMatchObject({ name: 'Helena' });
  });

  it('recusa atores que não existem', async () => {
    const client = new FakeFoundryClient();

    await expect(client.getActor('ninguem')).rejects.toBeInstanceOf(ActorNotFoundError);
    await expect(
      client.roll({ actorId: 'ninguem', formula: '1d20', mode: 'publicroll' }),
    ).rejects.toBeInstanceOf(ActorNotFoundError);
  });

  it('rola a fórmula e publica a mensagem no chat', async () => {
    const client = new FakeFoundryClient(undefined, () => 4);
    const event = firstValueFrom(client.events$);

    const result = await client.roll({ actorId: 'helena', formula: '2d6 + 1', mode: 'gmroll' });

    expect(result.total).toBe(9);
    await expect(event).resolves.toEqual({
      type: 'chatMessage',
      message: {
        id: result.chatMessageId,
        authorId: 'waystone-bot',
        speakerActorId: 'helena',
        mode: 'gmroll',
        whisper: ['gamemaster'],
        content: '',
        rolls: [{ formula: '2d6 + 1', total: 9, dice: result.dice }],
        fromBot: true,
      },
    });
  });

  it('aplica alterações por caminho e avisa da atualização', async () => {
    const client = new FakeFoundryClient();
    const events = firstValueFrom(client.events$.pipe(take(1), toArray()));

    await client.updateActor('helena', { 'system.attributes.hp.value': 4, name: 'Helena V.' });

    const actor = await client.getActor('helena');
    expect(actor.name).toBe('Helena V.');
    expect(actor.system).toMatchObject({ attributes: { hp: { value: 4, max: 10 } } });
    await expect(events).resolves.toEqual([
      { type: 'actorUpdated', actorId: 'helena', userId: 'waystone-bot' },
    ]);
  });

  it('lista os recursos em barra por tipo de ator', async () => {
    const client = new FakeFoundryClient();

    await expect(client.getTrackedAttributes('character')).resolves.toEqual([
      'attributes.hp',
      'attributes.mana',
    ]);
    await expect(client.getTrackedAttributes('npc')).resolves.toEqual([]);
  });

  it('lista os usuários do mundo com o personagem selecionado', async () => {
    const users = await new FakeFoundryClient().listUsers();

    expect(users).toContainEqual({
      id: 'user-ana',
      name: 'Ana',
      isGM: false,
      characterId: 'helena',
    });
    expect(users.filter((u) => u.isGM).map((u) => u.id)).toEqual(['gamemaster']);
  });
});
