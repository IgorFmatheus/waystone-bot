import type { Channel } from 'discord.js';

/**
 * Categoria do canal em que a interação aconteceu, subindo do tópico para o canal pai.
 * É a categoria que liga o canal a uma mesa.
 */
export function categoryOf(channel: Channel | null): string | null {
  if (!channel || channel.isDMBased()) return null;
  if (channel.isThread()) return channel.parent?.parentId ?? null;
  return channel.parentId;
}
