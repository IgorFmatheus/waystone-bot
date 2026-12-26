import type {
  ChatMessageData,
  ChatRollData,
  RollMode,
  RollResult,
} from '../../foundry/foundry-client.js';

/** Recursos que o adaptador oferece; definem quais botões aparecem no Discord. */
export type Capability = 'sheet' | 'formulaRoll' | 'namedRolls' | 'resources' | 'items' | 'actions';

export interface SheetResource {
  key: string;
  label: string;
  value: number;
  max?: number;
}

export interface SheetSection {
  label: string;
  rows: { label: string; value: string; rollId?: string }[];
}

export interface SheetView {
  actorId: string;
  name: string;
  img?: string;
  resources: SheetResource[];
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

export interface SystemAction {
  id: string;
  label: string;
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
  roll(actorId: string, req: RollRequest): Promise<RollResult>;
  /** Soma `delta` ao recurso, sem passar dos limites dele. */
  updateResource(actorId: string, key: string, delta: number): Promise<void>;
  actions(): SystemAction[];
  /** Cartão de uma mensagem do chat; especializações detalham, como os sucessos em Vampiro. */
  describeChatMessage(message: ChatMessageData): ChatView;
}
