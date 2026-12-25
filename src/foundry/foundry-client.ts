import type { Observable } from 'rxjs';

/** Situação do mundo ativo em uma instância do Foundry. */
export interface WorldStatus {
  online: boolean;
  worldId?: string;
  /** Igual ao `game.system.id` do Foundry; escolhe o adaptador de sistema. */
  systemId?: string;
}

/** Dados brutos de um ator, como o Foundry os entrega. */
export interface ActorData {
  id: string;
  name: string;
  img?: string;
  ownerUserIds: string[];
  system: Record<string, unknown>;
}

export type RollMode = 'publicroll' | 'gmroll' | 'blindroll' | 'selfroll';

export interface RollCommand {
  actorId: string;
  formula: string;
  mode: RollMode;
  flavor?: string;
}

export interface RollResult {
  total: number;
  formula: string;
  /** Mensagem criada no chat do Foundry, para não duplicar no Discord. */
  chatMessageId?: string;
  details?: Record<string, unknown>;
}

export type ActorChanges = Record<string, unknown>;

export type FoundryEvent =
  | { type: 'status'; status: WorldStatus }
  | { type: 'actorUpdated'; actorId: string }
  | { type: 'chatMessage'; messageId: string; mode: RollMode };

/** Única porta de acesso ao Foundry: o cliente simulado e o real a implementam. */
export interface FoundryClient {
  getStatus(): Promise<WorldStatus>;
  getActor(actorId: string): Promise<ActorData>;
  roll(req: RollCommand): Promise<RollResult>;
  updateActor(actorId: string, changes: ActorChanges): Promise<void>;
  readonly events$: Observable<FoundryEvent>;
}
