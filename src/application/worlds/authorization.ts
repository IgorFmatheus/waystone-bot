import type { FoundryInstanceConfig } from '../../config/instances.js';

/** Um mestre gerencia uma instância só nos servidores listados para ela no `instances.yaml`. */
export function canManageInstance(
  instance: FoundryInstanceConfig,
  guildId: string,
  userId: string,
): boolean {
  return instance.servidores.includes(guildId) && instance.mestres.includes(userId);
}
