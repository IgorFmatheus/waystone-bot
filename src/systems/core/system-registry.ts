import type { FoundryClient } from '../../foundry/foundry-client.js';
import { GenericAdapter } from './generic-adapter.js';
import type { SystemAdapter } from './system-adapter.js';

export type AdapterFactory = (foundry: FoundryClient) => SystemAdapter;

/**
 * Escolhe o adaptador de um mundo pelo `game.system.id`: especialização se houver,
 * senão o genérico. Os perfis em JSON entram entre os dois na etapa 4.
 */
export class SystemRegistry {
  constructor(private readonly specializations: ReadonlyMap<string, AdapterFactory> = new Map()) {}

  /** Nível de suporte do sistema, mostrado ao mestre no cadastro do mundo. */
  level(systemId: string): 'specialization' | 'generic' {
    return this.specializations.has(systemId) ? 'specialization' : 'generic';
  }

  create(systemId: string, foundry: FoundryClient): SystemAdapter {
    const specialization = this.specializations.get(systemId);
    return specialization ? specialization(foundry) : new GenericAdapter(foundry, systemId);
  }
}
