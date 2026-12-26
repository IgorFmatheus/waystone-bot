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

const dots = (values: Record<string, number>) =>
  Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value }]));

/**
 * Mundo de Vampiro: A Máscara no formato do sistema wod5e, para desenvolver o adaptador
 * sem um Foundry. Ana joga com Lúcia, uma Toreador; Bruno, com Marcos, um carniçal.
 */
export function vampireWorld(): FakeWorld {
  const attributes = dots({
    strength: 2,
    dexterity: 3,
    stamina: 2,
    charisma: 4,
    manipulation: 3,
    composure: 3,
    intelligence: 2,
    wits: 3,
    resolve: 2,
  });
  return {
    worldId: 'noites-de-sao-paulo',
    worldTitle: 'Noites de São Paulo',
    systemId: 'wod5e',
    trackedAttributes: {},
    users: [
      { id: 'gamemaster', name: 'Mestre', isGM: true },
      { id: 'user-ana', name: 'Ana', isGM: false, characterId: 'lucia' },
      { id: 'user-bruno', name: 'Bruno', isGM: false, characterId: 'marcos' },
    ],
    actors: [
      {
        id: 'lucia',
        name: 'Lúcia',
        type: 'vampire',
        ownerUserIds: ['user-ana'],
        system: {
          gamesystem: 'vampire',
          hunger: { value: 2, max: 5 },
          health: { max: 5, superficial: 1, aggravated: 0, value: 4 },
          willpower: { max: 6, superficial: 0, aggravated: 0, value: 6 },
          humanity: { value: 7, stains: 1 },
          blood: { potency: 1, generation: '' },
          headers: { generation: '12', concept: 'Galerista' },
          exp: { value: 5, max: 0 },
          experiences: [
            { name: 'Sessão 1', value: 40 },
            { name: 'Persuasão 3', value: -9 },
          ],
          attributes,
          skills: dots({ athletics: 1, brawl: 1, etiquette: 2, insight: 2, persuasion: 3 }),
          disciplines: dots({ auspex: 2, presence: 3, celerity: 1 }),
        },
        items: [
          {
            id: 'lucia-fascinio',
            name: 'Fascínio',
            type: 'power',
            description:
              '<p>Os mortais ao redor sentem <strong>atração</strong> pelo vampiro.</p><p>Dura uma cena.</p>',
            system: { discipline: 'presence', level: 1, cost: 0, dicepool: {} },
          },
          {
            id: 'lucia-olhar',
            name: 'Olhar Aterrorizante',
            type: 'power',
            system: {
              discipline: 'presence',
              level: 2,
              cost: 1,
              dicepool: {
                a: { path: 'attributes.charisma' },
                b: { path: 'disciplines.presence' },
              },
            },
          },
          { id: 'lucia-celular', name: 'Celular', type: 'gear', system: {} },
          {
            id: 'lucia-cla',
            name: 'Toreador',
            type: 'clan',
            description: '<p>Artistas e estetas, presos à beleza.</p>',
            system: {},
          },
          {
            id: 'lucia-seduzir',
            name: 'Seduzir na galeria',
            type: 'customRoll',
            sort: 1000,
            system: {
              modifier: 1,
              dicepool: {
                pool0: { path: 'attributes.charisma' },
                pool1: { path: 'skills.persuasion' },
              },
            },
          },
          {
            id: 'lucia-ouvir',
            name: 'Ouvir a conversa',
            type: 'customRoll',
            sort: 2000,
            system: {
              modifier: 0,
              dicepool: {
                pool0: { path: 'attributes.wits' },
                pool1: { path: 'skills.insight' },
                pool2: { path: 'disciplines.auspex' },
              },
            },
          },
          {
            id: 'lucia-predador',
            name: 'Sereia',
            type: 'predatorType',
            description: '<p>Caça seduzindo as vítimas.</p>',
            system: {
              dicepool: {
                a: { path: 'attributes.charisma' },
                b: { path: 'skills.persuasion' },
              },
            },
          },
        ],
      },
      {
        id: 'marcos',
        name: 'Marcos',
        type: 'ghoul',
        ownerUserIds: ['user-bruno'],
        system: {
          gamesystem: 'vampire',
          hunger: { value: 0, max: 5 },
          health: { max: 7, superficial: 0, aggravated: 0, value: 7 },
          willpower: { max: 4, superficial: 1, aggravated: 0, value: 3 },
          humanity: { value: 6, stains: 0 },
          blood: { potency: 0, generation: '' },
          attributes,
          skills: dots({ drive: 3, firearms: 2, brawl: 2 }),
          disciplines: dots({ potence: 1 }),
        },
        items: [],
      },
    ],
  };
}
