import { Injectable } from '@nestjs/common';
import { UserError } from '../../common/errors.js';
import type { FoundryInstanceConfig } from '../../config/instances.js';
import { FoundryConnections } from '../../foundry/foundry-connections.js';
import type { TableRow } from '../../persistence/schema.js';
import { TablesRepository } from '../../persistence/tables.repository.js';
import { SystemRegistry } from '../../systems/core/system-registry.js';

/** O que o mestre confere antes de confirmar o cadastro. */
export interface WorldPreview {
  instanceId: string;
  worldId: string;
  worldTitle: string;
  systemId: string;
  supportLevel: 'specialization' | 'generic';
}

/** Categoria, canais e cargos criados no Discord para a mesa. */
export interface TableResources {
  categoryId: string;
  tableChannelId: string;
  charactersChannelId: string;
  gmChannelId: string;
  playerRoleId: string;
  gmRoleId: string;
}

@Injectable()
export class WorldRegistrationService {
  constructor(
    private readonly foundry: FoundryConnections,
    private readonly systems: SystemRegistry,
    private readonly tables: TablesRepository,
  ) {}

  /** Instâncias que este mestre pode cadastrar neste servidor. */
  authorizedInstances(guildId: string, userId: string): FoundryInstanceConfig[] {
    return this.foundry.instances().filter((i) => isAuthorized(i, guildId, userId));
  }

  /** Confere a autorização e o mundo ativo da instância, sem alterar nada. */
  async preview(guildId: string, userId: string, instanceId: string): Promise<WorldPreview> {
    const instance = this.authorizedInstances(guildId, userId).find((i) => i.id === instanceId);
    if (!instance) {
      throw new UserError('Você não pode cadastrar esta instância neste servidor.');
    }
    const status = await this.foundry.client(instanceId).getStatus();
    if (!status.online || !status.worldId || !status.systemId) {
      throw new UserError(
        'Nenhum mundo ativo nesta instância. Abra o mundo no Foundry e tente de novo.',
      );
    }
    const existing = this.tables.findByWorld(instanceId, status.worldId);
    if (existing) throw alreadyRegistered(existing, guildId);
    return {
      instanceId,
      worldId: status.worldId,
      worldTitle: status.worldTitle ?? status.worldId,
      systemId: status.systemId,
      supportLevel: this.systems.level(status.systemId),
    };
  }

  /**
   * Repete a conferência na confirmação: a autorização, o mundo ativo ou o cadastro
   * podem ter mudado desde a prévia.
   */
  async confirm(
    guildId: string,
    userId: string,
    instanceId: string,
    worldId: string,
  ): Promise<WorldPreview> {
    const preview = await this.preview(guildId, userId, instanceId);
    if (preview.worldId !== worldId) {
      throw new UserError('O mundo ativo mudou desde a conferência. Use /world add de novo.');
    }
    return preview;
  }

  save(
    guildId: string,
    userId: string,
    preview: WorldPreview,
    resources: TableResources,
  ): TableRow {
    const existing = this.tables.findByWorld(preview.instanceId, preview.worldId);
    if (existing) throw alreadyRegistered(existing, guildId);
    return this.tables.insert({
      guildId,
      instanceId: preview.instanceId,
      worldId: preview.worldId,
      worldTitle: preview.worldTitle,
      systemId: preview.systemId,
      createdBy: userId,
      ...resources,
    });
  }
}

function isAuthorized(instance: FoundryInstanceConfig, guildId: string, userId: string): boolean {
  return instance.servidores.includes(guildId) && instance.mestres.includes(userId);
}

function alreadyRegistered(existing: TableRow, guildId: string): UserError {
  return new UserError(
    existing.guildId === guildId
      ? 'Este mundo já está cadastrado neste servidor.'
      : 'Este mundo já está cadastrado em outro servidor. Remova a mesa de lá com /world remove.',
  );
}
