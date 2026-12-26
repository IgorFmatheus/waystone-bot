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

/** Rolagem feita pelo bot, guardada para a lista de favoritas. */
export interface RecentRoll {
  label: string;
  formula?: string;
  rollId?: string;
}

/**
 * Tópico privado de um personagem em #personagens, com o painel fixado. Um por personagem em
 * cada mesa; quem divide o personagem divide o tópico.
 */
export const characterThreads = sqliteTable(
  'character_threads',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tableId: integer('table_id')
      .notNull()
      .references(() => tables.id, { onDelete: 'cascade' }),
    actorId: text('actor_id').notNull(),
    actorName: text('actor_name').notNull(),
    threadId: text('thread_id').notNull(),
    panelMessageId: text('panel_message_id'),
    /** Última rolagem pelo bot, para o botão Repetir e o rodapé do painel. */
    lastFormula: text('last_formula'),
    lastTotal: integer('last_total'),
    lastMode: text('last_mode', { enum: ['publicroll', 'gmroll', 'blindroll', 'selfroll'] }),
    /** Rolagem com nome do perfil, quando a última não foi por fórmula. */
    lastRollId: text('last_roll_id'),
    /** Últimas rolagens diferentes, da mais nova para a mais antiga, para as favoritas. */
    recentRolls: text('recent_rolls', { mode: 'json' }).$type<RecentRoll[]>(),
    createdAt: integer('created_at', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (t) => [
    uniqueIndex('character_threads_actor_unique').on(t.tableId, t.actorId),
    uniqueIndex('character_threads_thread_unique').on(t.threadId),
  ],
);

export type CharacterThreadRow = typeof characterThreads.$inferSelect;
export type NewCharacterThreadRow = typeof characterThreads.$inferInsert;

/** Auditoria: cada alteração feita pelo bot, com quem fez, em qual personagem e o valor anterior. */
export const auditLog = sqliteTable(
  'audit_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tableId: integer('table_id')
      .notNull()
      .references(() => tables.id, { onDelete: 'cascade' }),
    discordUserId: text('discord_user_id').notNull(),
    actorId: text('actor_id').notNull(),
    action: text('action', { enum: ['resource'] }).notNull(),
    key: text('key').notNull(),
    before: text('before').notNull(),
    after: text('after').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (t) => [index('audit_log_actor_idx').on(t.tableId, t.actorId)],
);

export type AuditRow = typeof auditLog.$inferSelect;
export type NewAuditRow = typeof auditLog.$inferInsert;

/**
 * Última ficha lida de cada personagem, para o painel e o /sheet com o mundo fechado. Os
 * donos ficam junto porque a permissão também precisa ser conferida offline.
 */
export const sheetCache = sqliteTable(
  'sheet_cache',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tableId: integer('table_id')
      .notNull()
      .references(() => tables.id, { onDelete: 'cascade' }),
    actorId: text('actor_id').notNull(),
    actorName: text('actor_name').notNull(),
    ownerUserIds: text('owner_user_ids', { mode: 'json' }).$type<string[]>().notNull(),
    /** `SheetView` do adaptador; vazio até a primeira leitura da ficha inteira. */
    sheet: text('sheet', { mode: 'json' }).$type<Record<string, unknown>>(),
    savedAt: integer('saved_at', { mode: 'timestamp' }).notNull(),
  },
  (t) => [uniqueIndex('sheet_cache_actor_unique').on(t.tableId, t.actorId)],
);

export type SheetCacheRow = typeof sheetCache.$inferSelect;

/**
 * Mensagem do chat do Foundry espelhada no Discord, uma linha por canal em que foi publicada,
 * para editar ou apagar junto quando o Foundry editar ou apagar a original.
 */
export const mirroredMessages = sqliteTable(
  'mirrored_messages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tableId: integer('table_id')
      .notNull()
      .references(() => tables.id, { onDelete: 'cascade' }),
    foundryMessageId: text('foundry_message_id').notNull(),
    channelId: text('channel_id').notNull(),
    discordMessageId: text('discord_message_id').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (t) => [
    index('mirrored_messages_foundry_idx').on(t.tableId, t.foundryMessageId),
    index('mirrored_messages_created_idx').on(t.createdAt),
  ],
);

export type MirroredMessageRow = typeof mirroredMessages.$inferSelect;

/**
 * Histórico de cada personagem: o que ele fez e o que aconteceu com ele, guardado por 90 dias.
 * `visibility` segue os modos de rolagem: todos (dono e mestre), só o dono ou só o mestre.
 */
export const historyEntries = sqliteTable(
  'history_entries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tableId: integer('table_id')
      .notNull()
      .references(() => tables.id, { onDelete: 'cascade' }),
    actorId: text('actor_id').notNull(),
    kind: text('kind', {
      enum: ['action', 'resource', 'effect', 'item', 'combat', 'absent'],
    }).notNull(),
    text: text('text').notNull(),
    visibility: text('visibility', { enum: ['all', 'owner', 'gm'] })
      .notNull()
      .default('all'),
    combatId: text('combat_id'),
    combatLabel: text('combat_label'),
    round: integer('round'),
    createdAt: integer('created_at', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (t) => [
    index('history_actor_idx').on(t.tableId, t.actorId, t.id),
    index('history_created_idx').on(t.createdAt),
  ],
);

export type HistoryRow = typeof historyEntries.$inferSelect;
export type NewHistoryRow = typeof historyEntries.$inferInsert;
export type HistoryVisibility = HistoryRow['visibility'];
