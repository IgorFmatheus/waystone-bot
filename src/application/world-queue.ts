import { Injectable } from '@nestjs/common';
import { KeyedQueue } from '../common/keyed-queue.js';

/**
 * Fila por instância do Foundry: as ações de um mundo rodam uma de cada vez, para que duas
 * alterações na mesma ficha não se atropelem. Mundos diferentes seguem em paralelo.
 */
@Injectable()
export class WorldQueue extends KeyedQueue {}
