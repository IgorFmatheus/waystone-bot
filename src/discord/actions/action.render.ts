import {
  ActionRowBuilder,
  EmbedBuilder,
  StringSelectMenuBuilder,
  type BaseMessageOptions,
  type EmbedBuilder as Embed,
} from 'discord.js';
import type { SystemAction } from '../../systems/core/system-adapter.js';

export const ACTION_ID = 'act/run';

/** Vinho da ficha Everest, como o painel de Vampiro. */
const ACCENT = 0xa53851;

/** Tela Ações, só para quem tocou: as ações do sistema num menu, com o resultado da última. */
export function actionsScreen(
  actorName: string,
  target: { tableId: number; actorId: string },
  actions: SystemAction[],
  notice?: string,
  extra: Embed[] = [],
): BaseMessageOptions {
  const embed = new EmbedBuilder()
    .setColor(ACCENT)
    .setTitle(`Ações de ${actorName}`)
    .setDescription(
      notice ?? 'Rolagens usam o último modo do personagem: pública, privada, cega ou própria.',
    );
  const components =
    actions.length > 0
      ? [
          new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
            new StringSelectMenuBuilder()
              .setCustomId(`${ACTION_ID}/${String(target.tableId)}/${target.actorId}`)
              .setPlaceholder('Escolha uma ação')
              .addOptions(
                actions.slice(0, 25).map((a) => ({ label: a.label.slice(0, 100), value: a.id })),
              ),
          ),
        ]
      : [];
  return { embeds: [embed, ...extra], components };
}
