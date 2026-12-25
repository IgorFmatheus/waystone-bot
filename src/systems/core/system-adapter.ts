import type { RollMode, RollResult } from '../../foundry/foundry-client.js';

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

/** Contrato de cada sistema de RPG: genérico, perfil JSON ou especialização. */
export interface SystemAdapter {
  /** Igual ao `game.system.id` do Foundry. */
  readonly systemId: string;
  capabilities(): Capability[];
  getSheet(actorId: string): Promise<SheetView>;
  /** Rolagens predefinidas para o autocomplete e os botões da ficha. */
  listRolls(actorId: string): Promise<RollOption[]>;
  roll(actorId: string, req: RollRequest): Promise<RollResult>;
  /** Soma `delta` ao recurso, sem passar dos limites dele. */
  updateResource(actorId: string, key: string, delta: number): Promise<void>;
  actions(): SystemAction[];
}
