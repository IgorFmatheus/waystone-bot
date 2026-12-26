/** Nomes em português das características do wod5e, como no livro da V5 em português. */

export const ATTRIBUTES: Record<string, string> = {
  strength: 'Força',
  dexterity: 'Destreza',
  stamina: 'Vigor',
  charisma: 'Carisma',
  manipulation: 'Manipulação',
  composure: 'Autocontrole',
  intelligence: 'Inteligência',
  wits: 'Raciocínio',
  resolve: 'Determinação',
};

export const SKILLS: Record<string, string> = {
  athletics: 'Atletismo',
  brawl: 'Briga',
  craft: 'Ofícios',
  drive: 'Condução',
  firearms: 'Armas de Fogo',
  larceny: 'Furto',
  melee: 'Armas Brancas',
  stealth: 'Furtividade',
  survival: 'Sobrevivência',
  animalken: 'Empatia com Animais',
  etiquette: 'Etiqueta',
  insight: 'Intuição',
  intimidation: 'Intimidação',
  leadership: 'Liderança',
  performance: 'Performance',
  persuasion: 'Persuasão',
  streetwise: 'Manha',
  subterfuge: 'Lábia',
  academics: 'Erudição',
  awareness: 'Prontidão',
  finance: 'Finanças',
  investigation: 'Investigação',
  medicine: 'Medicina',
  occult: 'Ocultismo',
  politics: 'Política',
  science: 'Ciência',
  technology: 'Tecnologia',
};

export const DISCIPLINES: Record<string, string> = {
  animalism: 'Animalismo',
  auspex: 'Auspícios',
  celerity: 'Rapidez',
  dominate: 'Dominação',
  fortitude: 'Fortitude',
  obfuscate: 'Ofuscação',
  potence: 'Potência',
  presence: 'Presença',
  protean: 'Metamorfose',
  sorcery: 'Feitiçaria de Sangue',
  oblivion: 'Oblívio',
  alchemy: 'Alquimia de Sangue Ralo',
  rituals: 'Rituais',
  ceremonies: 'Cerimônias',
};

/** Nome de uma chave desconhecida, como uma Disciplina criada pelo mestre: "nova_disciplina" vira "Nova disciplina". */
export function fallbackLabel(key: string): string {
  const text = key.replace(/[_-]+/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** ●●●○○, o jeito da ficha de mostrar pontos. */
export function dots(value: number, max = 5): string {
  const filled = Math.min(Math.max(value, 0), Math.max(max, value));
  return '●'.repeat(filled) + '○'.repeat(Math.max(max - filled, 0));
}

/** Colunas da ficha da V5: físicos, sociais e mentais, na ordem do livro. */
export const ATTRIBUTE_COLUMNS = [
  { label: 'Físicos', keys: ['strength', 'dexterity', 'stamina'] },
  { label: 'Sociais', keys: ['charisma', 'manipulation', 'composure'] },
  { label: 'Mentais', keys: ['intelligence', 'wits', 'resolve'] },
] as const;

export const SKILL_COLUMNS = [
  {
    label: 'Físicas',
    keys: [
      'athletics',
      'brawl',
      'craft',
      'drive',
      'firearms',
      'larceny',
      'melee',
      'stealth',
      'survival',
    ],
  },
  {
    label: 'Sociais',
    keys: [
      'animalken',
      'etiquette',
      'insight',
      'intimidation',
      'leadership',
      'performance',
      'persuasion',
      'streetwise',
      'subterfuge',
    ],
  },
  {
    label: 'Mentais',
    keys: [
      'academics',
      'awareness',
      'finance',
      'investigation',
      'medicine',
      'occult',
      'politics',
      'science',
      'technology',
    ],
  },
] as const;

/** Tipo de ator na linha sob o nome. */
export const ACTOR_TYPES: Record<string, string> = {
  vampire: 'Vampiro',
  ghoul: 'Carniçal',
  mortal: 'Mortal',
  hunter: 'Caçador',
  werewolf: 'Lobisomem',
};
