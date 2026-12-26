import type { Observable } from 'rxjs';
import { UserError } from '../common/errors.js';
import type { DiceRoll } from '../dice/formula.js';

/** Situação do mundo ativo em uma instância do Foundry. */
export interface WorldStatus {
  online: boolean;
  worldId?: string;
  worldTitle?: string;
  /** Igual ao `game.system.id` do Foundry; escolhe o adaptador de sistema. */
  systemId?: string;
  /** Usuário do Foundry com que o bot entrou; as mudanças dele vêm do próprio bot. */
  userId?: string;
}

/** Usuário do Foundry; cada jogador tem o seu, criado pelo mestre. */
export interface FoundryUser {
  id: string;
  name: string;
  isGM: boolean;
  /** Personagem selecionado no usuário: vira o personagem principal no Discord. */
  characterId?: string;
  /** Fichas de que o usuário é dono, fora as de grupo; servem quando nenhuma foi selecionada. */
  ownedActorIds?: string[];
}

export interface ItemData {
  id: string;
  name: string;
  type: string;
  img?: string;
  /** Dados do item no sistema, sem a descrição, como nível e custo de um poder. */
  system?: Record<string, unknown>;
  /** Descrição do item em HTML, como o Foundry guarda; vem à parte do `system`. */
  description?: string;
  /** Ordem manual do item na ficha, como a das rolagens salvas. */
  sort?: number;
}

/** Dados de um ator, como o Foundry os entrega. */
export interface ActorData {
  id: string;
  name: string;
  type: string;
  img?: string;
  /** Usuários do Foundry com permissão de Proprietário. */
  ownerUserIds: string[];
  system: Record<string, unknown>;
  items: ItemData[];
}

/** Modos de rolagem do Foundry: pública, privada (mestre), cega e própria. */
export type RollMode = 'publicroll' | 'gmroll' | 'blindroll' | 'selfroll';

export interface RollCommand {
  actorId: string;
  /** Fórmula já validada por `parseFormula`. */
  formula: string;
  mode: RollMode;
  flavor?: string;
}

/**
 * Parada de dados de World of Darkness 5e, rolada pela API do sistema para que o Foundry
 * aplique as próprias regras, como a Fome que sobe num Teste de sangue.
 */
export interface Wod5eRollCommand {
  system: 'wod5e';
  actorId: string;
  mode: RollMode;
  /** Título do cartão no chat, como "Força + Briga". */
  title: string;
  basicDice: number;
  hungerDice: number;
  /** 0 quando não informada. */
  difficulty: number;
  /** Teste de sangue: cada dado de Fome que falha aumenta a Fome. */
  increaseHunger?: boolean;
  /** Rola os dados de Fome duas vezes e fica com o melhor, pela Potência do Sangue. */
  rerollHunger?: boolean;
}

/** Rolagem pelas regras de um sistema; cada sistema com API própria entra nesta união. */
export type SystemRollCommand = Wod5eRollCommand;

export interface RollResult {
  formula: string;
  total: number;
  dice: DiceRoll[];
  /** Resultado nas palavras do sistema, como "3 sucessos · crítico confuso". */
  summary?: string;
  /** Mensagem criada no chat do Foundry, para não duplicar no Discord. */
  chatMessageId?: string;
  /** Dados de uma rolagem de World of Darkness, que o Discord desenha um a um. */
  v5?: V5Dice;
}

/** Valores dos dados de uma rolagem de V5, para desenhar e rerrolar. */
export interface V5Dice {
  basic: number[];
  hunger: number[];
  difficulty: number;
  /**
   * `pool` conta sucessos; `rouse` e `remorse` só dizem se a Fome subiu ou se houve remorso,
   * e o resumo é o resultado.
   */
  kind: 'pool' | 'rouse' | 'remorse';
  /** Dados comuns que podem ser rerrolados com Força de Vontade. */
  rerollable: boolean;
  /** Índices dos dados comuns já rerrolados. */
  rerolled?: number[];
  /** O que veio antes da parada, como o Teste de sangue de um poder ou do Blood Surge. */
  note?: string;
}

/** Alterações no formato de `Actor#update`, com caminhos como `system.attributes.hp.value`. */
export type ActorChanges = Record<string, unknown>;

/** Rolagem dentro de uma mensagem do chat. */
export interface ChatRollData {
  formula: string;
  total: number;
  dice: DiceRoll[];
  /** Dificuldade guardada pelo sistema na rolagem, como em World of Darkness. */
  difficulty?: number;
}

/** Mensagem do chat do Foundry, já com o modo de rolagem deduzido dos destinatários. */
export interface ChatMessageData {
  id: string;
  /** Usuário do Foundry que criou a mensagem. */
  authorId?: string;
  /** Nome desse usuário, para quando a mensagem não diz quem fala. */
  authorName?: string;
  /** Ator que fala ou rola, quando há um. */
  speakerActorId?: string;
  /** Nome exibido como autor, como o de um NPC. */
  speakerAlias?: string;
  mode: RollMode;
  /** Usuários que recebem o sussurro; vazio quando todos veem. */
  whisper: string[];
  flavor?: string;
  /** Conteúdo em HTML, como o Foundry guarda. */
  content: string;
  /**
   * Cartão de item que o sistema guarda à parte do conteúdo, nos flags dele: no wod5e, o
   * botão de mandar um poder ao chat deixa o conteúdo vazio e põe nome e descrição ali.
   */
  itemCard?: { name?: string; description?: string };
  rolls: ChatRollData[];
  /** Criada pelo próprio bot; não volta ao Discord. */
  fromBot: boolean;
}

export type ChangeAction = 'added' | 'removed';

export type FoundryEvent =
  | { type: 'status'; status: WorldStatus }
  /** `userId` é quem fez a última das mudanças agrupadas. */
  | { type: 'actorUpdated'; actorId: string; userId?: string }
  | { type: 'chatMessage'; message: ChatMessageData }
  | { type: 'chatMessageUpdated'; message: ChatMessageData }
  | { type: 'chatMessageDeleted'; messageId: string }
  | { type: 'actorEffect'; actorId: string; name: string; action: ChangeAction }
  | { type: 'actorItem'; actorId: string; name: string; action: ChangeAction }
  | {
      type: 'combat';
      action: 'started' | 'turn' | 'ended';
      combatId: string;
      /** Nome da cena do combate, quando houver. */
      label: string;
      round: number;
      /** Ator da vez. */
      actorId?: string;
      actorIds: string[];
    };

/** O mundo da instância está fechado, trocado ou sem conexão com o bot. */
export class WorldOfflineError extends UserError {
  override name = 'WorldOfflineError';

  constructor(
    message = 'O mundo desta mesa está fechado no Foundry agora. Tente de novo quando o mestre abrir.',
  ) {
    super(message);
  }
}

/**
 * A instância está online, mas com outro mundo aberto. Para o bot é o mesmo que fechado: ele
 * nunca mostra nem altera personagens de um mundo que não é o da mesa.
 */
export class OtherWorldOpenError extends WorldOfflineError {
  override name = 'OtherWorldOpenError';

  constructor(openWorld: string, tableWorld: string) {
    super(
      `A instância está com outro mundo aberto (${openWorld}), não o desta mesa ` +
        `(${tableWorld}). Peça ao mestre para abrir ${tableWorld} no Foundry.`,
    );
  }
}

/** O mundo não tem o sistema, ou a API dele, que a rolagem pede. */
export class SystemRollUnavailableError extends UserError {
  override name = 'SystemRollUnavailableError';

  constructor(system: string) {
    super(`Este mundo não oferece as rolagens do sistema ${system}. Avise o mestre.`);
  }
}

export class ActorNotFoundError extends UserError {
  override name = 'ActorNotFoundError';

  constructor(readonly actorId: string) {
    super('Personagem não encontrado no Foundry.');
  }
}

/** Única porta de acesso ao Foundry: o cliente simulado e o real a implementam. */
/** Print da ficha, com as abas que ela tem e a que ficou aberta. */
export interface SheetCapture {
  png: Buffer;
  /** Ids das abas da ficha; vazio quando a ficha não informa. */
  tabs: string[];
  active?: string;
}

export interface FoundryClient {
  getStatus(): Promise<WorldStatus>;
  getActor(actorId: string): Promise<ActorData>;
  listUsers(): Promise<FoundryUser[]>;
  /**
   * Caminhos dos recursos em barra que o sistema declara para um tipo de ator, como
   * `attributes.hp`; no Foundry vêm de `TokenDocument.getTrackedAttributes`.
   */
  getTrackedAttributes(actorType: string): Promise<string[]>;
  roll(req: RollCommand): Promise<RollResult>;
  /** Rolagem pela API do sistema do mundo; falha se o sistema não for o do comando. */
  systemRoll(req: SystemRollCommand): Promise<RollResult>;
  updateActor(actorId: string, changes: ActorChanges): Promise<void>;
  /**
   * Imagem PNG da ficha do ator como o Foundry a desenha, na aba pedida; sem aba, a ficha
   * como ela abre.
   */
  sheetImage(actorId: string, tab?: string): Promise<SheetCapture>;
  readonly events$: Observable<FoundryEvent>;
}
