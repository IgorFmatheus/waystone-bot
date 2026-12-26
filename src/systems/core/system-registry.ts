import type { FoundryClient } from '../../foundry/foundry-client.js';
import { ProfileAdapter } from '../profiles/profile-adapter.js';
import type { SystemProfile } from '../profiles/profile.js';
import { GenericAdapter } from './generic-adapter.js';
import type { SystemAdapter } from './system-adapter.js';

export type AdapterFactory = (foundry: FoundryClient) => SystemAdapter;

export type SupportLevel = 'specialization' | 'profile' | 'generic';

/**
 * Escolhe o adaptador de um mundo pelo `game.system.id`, nesta ordem: especialização, perfil
 * em JSON, genérico.
 */
export class SystemRegistry {
  constructor(
    private readonly specializations: ReadonlyMap<string, AdapterFactory> = new Map(),
    private readonly profiles: ReadonlyMap<string, SystemProfile> = new Map(),
  ) {}

  /** Nível de suporte do sistema, mostrado ao mestre no cadastro do mundo. */
  level(systemId: string): SupportLevel {
    if (this.specializations.has(systemId)) return 'specialization';
    return this.profiles.has(systemId) ? 'profile' : 'generic';
  }

  create(systemId: string, foundry: FoundryClient): SystemAdapter {
    const specialization = this.specializations.get(systemId);
    if (specialization) return specialization(foundry);
    const profile = this.profiles.get(systemId);
    return profile ? new ProfileAdapter(foundry, profile) : new GenericAdapter(foundry, systemId);
  }
}
