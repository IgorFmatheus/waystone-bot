import type { Channel } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { categoryOf } from './channel-context.js';

function channel(props: {
  dm?: boolean;
  thread?: boolean;
  parentId?: string;
  grandParentId?: string;
}) {
  return {
    isDMBased: () => props.dm ?? false,
    isThread: () => props.thread ?? false,
    parentId: props.parentId ?? null,
    parent: props.grandParentId ? { parentId: props.grandParentId } : null,
  } as unknown as Channel;
}

describe('categoryOf', () => {
  it('usa a categoria do canal ou do canal pai de um tópico', () => {
    expect(categoryOf(channel({ parentId: 'cat' }))).toBe('cat');
    expect(
      categoryOf(channel({ thread: true, parentId: 'personagens', grandParentId: 'cat' })),
    ).toBe('cat');
  });

  it('não tem categoria em DMs nem sem canal', () => {
    expect(categoryOf(channel({ dm: true }))).toBeNull();
    expect(categoryOf(null)).toBeNull();
  });
});
