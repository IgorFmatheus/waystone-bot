import { Injectable } from '@nestjs/common';

/**
 * Fila por instância do Foundry: as ações de um mundo rodam uma de cada vez, para que duas
 * alterações na mesma ficha não se atropelem. Mundos diferentes seguem em paralelo.
 */
@Injectable()
export class WorldQueue {
  private readonly tails = new Map<string, Promise<unknown>>();

  run<T>(instanceId: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(instanceId) ?? Promise.resolve();
    const result = previous.then(task, task);
    const tail = result.catch(() => undefined);
    this.tails.set(instanceId, tail);
    void tail.then(() => {
      if (this.tails.get(instanceId) === tail) this.tails.delete(instanceId);
    });
    return result;
  }
}
