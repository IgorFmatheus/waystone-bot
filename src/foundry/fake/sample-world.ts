import type { ActorData, FoundryUser } from '../foundry-client.js';

export interface FakeWorld {
  worldId: string;
  worldTitle: string;
  systemId: string;
  users: FoundryUser[];
  actors: ActorData[];
  trackedAttributes: Record<string, string[]>;
}

/** Mundo de exemplo para desenvolver sem um Foundry rodando. */
export function sampleWorld(): FakeWorld {
  return {
    worldId: 'mundo-de-teste',
    worldTitle: 'Mundo de Teste',
    systemId: 'waystone-fake',
    trackedAttributes: { character: ['attributes.hp', 'attributes.mana'] },
    users: [
      { id: 'gamemaster', name: 'Mestre', isGM: true },
      { id: 'user-ana', name: 'Ana', isGM: false, characterId: 'helena' },
      { id: 'user-bruno', name: 'Bruno', isGM: false, characterId: 'doran' },
      { id: 'user-carla', name: 'Carla', isGM: false },
    ],
    actors: [
      {
        id: 'helena',
        name: 'Helena',
        type: 'character',
        ownerUserIds: ['user-ana'],
        system: {
          attributes: { hp: { value: 7, max: 10 }, mana: { value: 3, max: 5 } },
          level: 3,
        },
        items: [
          { id: 'helena-espada', name: 'Espada longa', type: 'weapon' },
          { id: 'helena-pocao', name: 'Poção de cura', type: 'consumable' },
        ],
      },
      {
        id: 'doran',
        name: 'Doran',
        type: 'character',
        ownerUserIds: ['user-bruno'],
        system: {
          attributes: { hp: { value: 12, max: 12 }, mana: { value: 0, max: 0 } },
          level: 3,
        },
        items: [{ id: 'doran-machado', name: 'Machado', type: 'weapon' }],
      },
    ],
  };
}
