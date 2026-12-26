import type {
  ChatMessageData,
  ChatRollData,
  RollMode,
  RollResult,
  V5Dice,
} from '../../foundry/foundry-client.js';

/** Recursos que o adaptador oferece; definem quais botões aparecem no Discord. */
export type Capability =
  | 'sheet'
  | 'formulaRoll'
  /** Rolagem por parada de dados, como atributo + habilidade em World of Darkness. */
  | 'dicePool'
  | 'namedRolls'
  | 'resources'
  | 'items'
  | 'actions'
  /** Imagem da ficha como o Foundry a desenha, capturada pela sessão do bot. */
  | 'sheetImage';

export interface SheetResource {
  key: string;
  label: string;
  value: number;
  max?: number;
  /** Complemento mostrado junto da barra, como o dano superficial e o agravado. */
  detail?: string;
  /**
   * Caixinhas no lugar da barra, como nas fichas de World of Darkness: `lead` marcadas no
   * começo, `half` meio marcadas e `tail` marcadas no fim; as outras ficam vazias.
   */
  track?: {
    lead?: number;
    half?: number;
    tail?: number;
    /** `blood` pinta as marcadas do começo de vermelho, como a Fome; sem ele, ficam claras. */
    tone?: 'blood';
  };
  /** `false` mostra só o valor, como "Humanidade 7", sem o máximo. */
  showMax?: boolean;
}

/** Bloco do resumo da ficha no painel, como uma coluna de atributos. */
export interface SheetBlock {
  label: string;
  text: string;
  /** Blocos lado a lado, em até três colunas no Discord. */
  inline?: boolean;
  /* Um bloco sem texto vira um título de seção, como "ATRIBUTOS". */
}

/** Aba da ficha do Foundry que pode virar imagem. */
export interface SheetTab {
  id: string;
  label: string;
}

export interface SheetSection {
  label: string;
  rows: {
    label: string;
    value: string;
    rollId?: string;
    /** Descrição em texto do Discord, que a ficha mostra em "Ver descrição". */
    description?: string;
  }[];
}

export interface SheetView {
  actorId: string;
  name: string;
  img?: string;
  /** Linha sob o nome, como "Vampiro · Toreador · 12ª geração". */
  subtitle?: string;
  /** Cor de destaque do painel. */
  color?: number;
  /** Dados curtos ao lado do estado do mundo, como "Potência do Sangue 1". */
  facts?: string[];
  resources: SheetResource[];
  /** Resumo no painel, no formato da ficha do sistema; sem ele, o painel mostra só os recursos. */
  overview?: SheetBlock[];
  sections: SheetSection[];
}

export interface RollOption {
  id: string;
  label: string;
}

export interface RollRequest {
  /** Rolagem predefinida, vinda de `listRolls`. */
  rollId?: string;
  /** Fórmula livre, validada antes de chegar ao Foundry. */
  formula?: string;
  /** Usada só por sistemas com sucessos, como Vampiro; o genérico a ignora. */
  difficulty?: number;
  bonus?: number;
  mode: RollMode;
  /** Texto exibido junto com a rolagem, como o nome do teste. */
  flavor?: string;
}

/** Ação do sistema, como um Teste de sangue ou sofrer dano agravado. */
export interface SystemAction {
  id: string;
  label: string;
  /** Ações que são rolagens passam pelo fluxo das rolagens, com cartão e Repetir. */
  rollId?: string;
}

/** Característica que entra numa parada de dados, como Força ou Briga. */
export interface PoolTrait {
  key: string;
  label: string;
  value: number;
}

/** Opções da tela de parada: a primeira característica e a que se soma a ela. */
export interface DicePoolOptions {
  first: PoolTrait[];
  second: PoolTrait[];
  /** Dados que o Blood Surge soma para este personagem; sem ele, a opção não aparece. */
  surge?: number;
}

/** Rerrolagem de até 3 dados comuns de uma rolagem de parada, paga com Força de Vontade. */
export interface WillpowerReroll {
  /** Nome da rolagem, para o chat do Foundry. */
  title: string;
  dice: V5Dice;
  /** Índices dos dados comuns a rerrolar. */
  indices: number[];
  mode: RollMode;
}

/** Cartão de uma mensagem do chat do Foundry no Discord. */
export interface ChatView {
  /** Personagem, NPC ou usuário que falou. */
  author: string;
  /** Título do cartão, como o nome do item ou o tipo do teste. */
  title?: string;
  /** Texto sem HTML. */
  text?: string;
  rolls: ChatRollData[];
  /** Resultado nas palavras do sistema, como "3 sucessos · crítico confuso". */
  summary?: string;
  /** Dados de uma rolagem de World of Darkness, que o Discord desenha um a um. */
  v5?: V5Dice;
}

/** Contrato de cada sistema de RPG: genérico, perfil JSON ou especialização. */
export interface SystemAdapter {
  /** Igual ao `game.system.id` do Foundry. */
  readonly systemId: string;
  capabilities(): Capability[];
  getSheet(actorId: string): Promise<SheetView>;
  /** Rolagens predefinidas para o autocomplete e os botões da ficha. */
  listRolls(actorId: string): Promise<RollOption[]>;
  /** Rolagens com nome sugeridas na lista de favoritas da tela Nova rolagem. */
  favorites(): RollOption[];
  /** Nome de uma rolagem com nome ou de uma parada, para o cartão e o Repetir. */
  describeRoll(actorId: string, rollId: string): Promise<string | undefined>;
  /** Características da ficha para montar uma parada; só com a capacidade `dicePool`. */
  dicePool(actorId: string): Promise<DicePoolOptions>;
  roll(actorId: string, req: RollRequest): Promise<RollResult>;
  /** Soma `delta` ao recurso, sem passar dos limites dele. */
  updateResource(actorId: string, key: string, delta: number): Promise<void>;
  actions(actorId: string): Promise<SystemAction[]>;
  /** Executa uma ação que não é rolagem e devolve a linha do histórico. */
  runAction(actorId: string, actionId: string): Promise<string>;
  /** Cartão de uma mensagem do chat; especializações detalham, como os sucessos em Vampiro. */
  describeChatMessage(message: ChatMessageData): ChatView;
  /**
   * Abas da ficha do Foundry que podem virar imagem; vazio é a ficha como ela abre. Abas
   * com anotações, biografia ou configurações ficam de fora.
   */
  sheetTabs(): SheetTab[];
  /** Só em sistemas com Força de Vontade, como Vampiro: devolve a rolagem com os dados novos. */
  willpowerReroll?(actorId: string, req: WillpowerReroll): Promise<RollResult>;
}
