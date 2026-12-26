import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { FoundryConnections } from '../foundry/foundry-connections.js';
import { HistoryService } from './history/history.service.js';

/** Milissegundos até a próxima vez em que o relógio local marcar `hour`:00. */
export function msUntilHour(now: Date, hour: number): number {
  const next = new Date(now);
  next.setHours(hour, 0, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
}

/**
 * Rotina diária, fora do horário de jogo: apaga o histórico antigo e reinicia as sessões do
 * Foundry, que acumulam memória com o mundo aberto por dias.
 */
@Injectable()
export class MaintenanceService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(MaintenanceService.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly foundry: FoundryConnections,
    private readonly history: HistoryService,
  ) {}

  onApplicationBootstrap() {
    this.schedule();
  }

  onApplicationShutdown() {
    clearTimeout(this.timer);
  }

  async run(): Promise<void> {
    try {
      const removed = this.history.purge();
      if (removed > 0)
        this.logger.log(`${String(removed)} entrada(s) antigas do histórico apagadas`);
      await this.foundry.restartSessions();
    } catch (error) {
      this.logger.error(`Rotina diária falhou: ${String(error)}`);
    }
  }

  private schedule() {
    const hour = this.config.get('DAILY_RESTART_HOUR', { infer: true });
    this.timer = setTimeout(
      () => {
        void this.run().finally(() => {
          this.schedule();
        });
      },
      msUntilHour(new Date(), hour),
    );
    this.timer.unref();
  }
}
