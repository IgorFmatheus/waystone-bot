import { EmbedBuilder, type InteractionEditReplyOptions } from 'discord.js';
import type { InstanceOverview } from '../../application/worlds/world-registration.service.js';

/** O Discord aceita até 25 campos por embed e 1024 caracteres por campo. */
const MAX_FIELDS = 25;
const MAX_FIELD = 1024;

/** Nome de um servidor; `undefined` quando o bot não está nele. */
export type GuildName = (guildId: string) => string | undefined;

function serverLine(
  server: InstanceOverview['servers'][number],
  guildName: GuildName,
  currentGuildId: string,
): string {
  const name = guildName(server.guildId);
  const here = server.guildId === currentGuildId ? ' · este servidor' : '';
  const title = name
    ? `**${name}** (\`${server.guildId}\`)${here}`
    : `\`${server.guildId}\`${here} · o bot não está neste servidor`;
  const tables =
    server.tables.length === 0
      ? 'sem mesa cadastrada'
      : server.tables
          .map((t) => `mesa ${t.worldTitle}${t.status === 'suspended' ? ' (suspensa)' : ''}`)
          .join(', ');
  return `• ${title}\n  ${tables}`;
}

/** As instâncias em que o usuário é mestre e de qual servidor é cada uma. */
export function instancesMessage(
  overview: InstanceOverview[],
  guildName: GuildName,
  currentGuildId: string,
): InteractionEditReplyOptions {
  if (overview.length === 0) {
    return {
      content:
        'Você não é mestre de nenhuma instância. Peça para incluírem seu ID no instances.yaml.',
    };
  }
  const embed = new EmbedBuilder()
    .setTitle('Instâncias do Foundry')
    .setDescription('As instâncias em que você é mestre e os servidores de cada uma.')
    .addFields(
      overview.slice(0, MAX_FIELDS).map((instance) => {
        const value = instance.servers
          .map((s) => serverLine(s, guildName, currentGuildId))
          .join('\n');
        return {
          name: instance.instanceId,
          value: value.length > MAX_FIELD ? `${value.slice(0, MAX_FIELD - 1)}…` : value,
        };
      }),
    );
  if (overview.length > MAX_FIELDS) {
    embed.setFooter({
      text: `Mais ${String(overview.length - MAX_FIELDS)} instâncias não cabem aqui.`,
    });
  }
  return { embeds: [embed] };
}
