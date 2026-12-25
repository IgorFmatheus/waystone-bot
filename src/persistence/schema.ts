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
