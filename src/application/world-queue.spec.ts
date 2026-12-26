import { describe, expect, it } from 'vitest';
import { WorldQueue } from './world-queue.js';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

describe('WorldQueue', () => {
  it('roda as tarefas de um mundo uma de cada vez, em ordem', async () => {
    const queue = new WorldQueue();
    const order: string[] = [];
    const gate = deferred();

    const first = queue.run('vampire', async () => {
      order.push('a:start');
      await gate.promise;
      order.push('a:end');
    });
    const second = queue.run('vampire', () => Promise.resolve(order.push('b')));
    await Promise.resolve();
    expect(order).toEqual(['a:start']);

    gate.resolve();
    await Promise.all([first, second]);
    expect(order).toEqual(['a:start', 'a:end', 'b']);
  });

  it('não trava a fila quando uma tarefa falha', async () => {
    const queue = new WorldQueue();

    await expect(queue.run('vampire', () => Promise.reject(new Error('falhou')))).rejects.toThrow();
    await expect(queue.run('vampire', () => Promise.resolve(42))).resolves.toBe(42);
  });

  it('deixa mundos diferentes em paralelo', async () => {
    const queue = new WorldQueue();
    const gate = deferred();
    const slow = queue.run('vampire', () => gate.promise);

    await expect(queue.run('wildlands', () => Promise.resolve('ok'))).resolves.toBe('ok');
    gate.resolve();
    await slow;
  });
});
