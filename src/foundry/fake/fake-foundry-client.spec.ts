import { firstValueFrom, take, toArray } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ActorNotFoundError, type FoundryEvent } from '../foundry-client.js';
import { FakeFoundryClient } from './fake-foundry-client.js';
import { vampireWorld } from './sample-world.js';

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
      ownedActorIds: ['helena'],
    });
    expect(users.filter((u) => u.isGM).map((u) => u.id)).toEqual(['gamemaster']);
  });
});

describe('FakeFoundryClient no mundo de Vampiro', () => {
  it('rola paradas de d10 e sobe a Fome nos Testes de sangue que falham', async () => {
    const client = new FakeFoundryClient(vampireWorld(), () => 3);
    const messages: FoundryEvent[] = [];
    client.events$.subscribe((e) => messages.push(e));

    const result = await client.systemRoll({
      system: 'wod5e',
      actorId: 'lucia',
      mode: 'publicroll',
      title: 'Teste de sangue',
      basicDice: 0,
      hungerDice: 1,
      difficulty: 0,
      increaseHunger: true,
    });

    expect(result).toMatchObject({ formula: '1dgcs>5', total: 0 });
    expect((await client.getActor('lucia')).system).toMatchObject({ hunger: { value: 3 } });
    expect(messages.map((m) => m.type)).toEqual(['chatMessage', 'actorUpdated']);
    await expect(
      new FakeFoundryClient().systemRoll({
        system: 'wod5e',
        actorId: 'helena',
        mode: 'publicroll',
        title: 'X',
        basicDice: 1,
        hungerDice: 0,
        difficulty: 0,
      }),
    ).rejects.toThrow(/não oferece/);
  });
});
