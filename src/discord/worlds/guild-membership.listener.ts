import { Injectable, Logger } from '@nestjs/common';
import { Context, type ContextOf, On } from 'necord';
import { TableAdminService } from '../../application/worlds/table-admin.service.js';

/** Suspende as mesas quando o bot sai de um servidor e as reativa quando ele volta. */
@Injectable()
export class GuildMembershipListener {
  private readonly logger = new Logger(GuildMembershipListener.name);

  constructor(private readonly tables: TableAdminService) {}

  @On('guildDelete')
  onLeave(@Context() [guild]: ContextOf<'guildDelete'>) {
    const count = this.tables.suspendGuild(guild.id);
    if (count > 0)
      this.logger.log(`${count} mesa(s) suspensa(s): bot saiu do servidor ${guild.id}`);
  }

  @On('guildCreate')
  onJoin(@Context() [guild]: ContextOf<'guildCreate'>) {
    const count = this.tables.resumeGuild(guild.id);
    if (count > 0) this.logger.log(`${count} mesa(s) reativada(s) no servidor ${guild.id}`);
  }
}
