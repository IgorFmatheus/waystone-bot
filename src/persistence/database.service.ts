import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { openDatabase, type Database } from './database.js';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly db: Database;
  private readonly close: () => void;

  constructor(config: ConfigService<Env, true>) {
    ({ db: this.db, close: this.close } = openDatabase(
      config.get('DATABASE_PATH', { infer: true }),
    ));
  }

  onModuleDestroy() {
    this.close();
  }
}
