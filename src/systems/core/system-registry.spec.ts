import { describe, expect, it } from 'vitest';
import { FakeFoundryClient } from '../../foundry/fake/fake-foundry-client.js';
import { GenericAdapter } from './generic-adapter.js';
import { SystemRegistry } from './system-registry.js';

class SpecialAdapter extends GenericAdapter {}

describe('SystemRegistry', () => {
  const foundry = new FakeFoundryClient();

  it('usa a especialização do sistema quando existe', () => {
    const registry = new SystemRegistry(
      new Map([['wod5e', (f) => new SpecialAdapter(f, 'wod5e')]]),
    );

    expect(registry.create('wod5e', foundry)).toBeInstanceOf(SpecialAdapter);
    expect(registry.level('wod5e')).toBe('specialization');
  });

  it('cai no genérico para sistemas sem especialização', () => {
    const adapter = new SystemRegistry().create('dnd5e', foundry);

    expect(adapter).toBeInstanceOf(GenericAdapter);
    expect(adapter.systemId).toBe('dnd5e');
    expect(new SystemRegistry().level('dnd5e')).toBe('generic');
  });
});
