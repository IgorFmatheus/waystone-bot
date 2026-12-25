import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * Mesa: um mundo do Foundry (instância + ID do mundo) cadastrado em um servidor do Discord,
 * com a categoria, os canais e os cargos criados para ele.
 */
export const tables = sqliteTable(
  'tables',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    guildId: text('guild_id').notNull(),
    instanceId: text('instance_id').notNull(),
    worldId: text('world_id').notNull(),
    worldTitle: text('world_title').notNull(),
    systemId: text('system_id').notNull(),
    status: text('status', { enum: ['active', 'suspended'] })
      .notNull()
      .default('active'),
    categoryId: text('category_id').notNull(),
    tableChannelId: text('table_channel_id').notNull(),
    charactersChannelId: text('characters_channel_id').notNull(),
    gmChannelId: text('gm_channel_id').notNull(),
    /** Criado na primeira vez que um convite não pode ir por mensagem direta. */
    invitesChannelId: text('invites_channel_id'),
    playerRoleId: text('player_role_id').notNull(),
    gmRoleId: text('gm_role_id').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (t) => [
    // um mundo pertence a um único servidor
    uniqueIndex('tables_world_unique').on(t.instanceId, t.worldId),
    index('tables_guild_idx').on(t.guildId),
  ],
);

export type TableRow = typeof tables.$inferSelect;
export type NewTableRow = typeof tables.$inferInsert;

/**
 * Vínculo entre uma conta do Discord e um usuário do Foundry em uma mesa. Só vale quando o
 * mestre e o jogador confirmam; até lá fica pendente e expira.
 */
export const links = sqliteTable(
  'links',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tableId: integer('table_id')
      .notNull()
      .references(() => tables.id, { onDelete: 'cascade' }),
    discordUserId: text('discord_user_id').notNull(),
    foundryUserId: text('foundry_user_id').notNull(),
    foundryUserName: text('foundry_user_name').notNull(),
    status: text('status', { enum: ['pending', 'active'] })
      .notNull()
      .default('pending'),
    initiatedBy: text('initiated_by', { enum: ['gm', 'player'] }).notNull(),
    /** Mestre que confirmou; vazio enquanto o mestre não confirma. */
    gmConfirmedBy: text('gm_confirmed_by'),
    playerConfirmed: integer('player_confirmed', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
    expiresAt: integer('expires_at', { mode: 'timestamp' }),
    activatedAt: integer('activated_at', { mode: 'timestamp' }),
  },
  (t) => [
    // um jogador por usuário do Foundry e um usuário do Foundry por jogador, em cada mesa
    uniqueIndex('links_discord_unique').on(t.tableId, t.discordUserId),
    uniqueIndex('links_foundry_unique').on(t.tableId, t.foundryUserId),
  ],
);

export type LinkRow = typeof links.$inferSelect;
export type NewLinkRow = typeof links.$inferInsert;
