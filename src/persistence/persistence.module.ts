import { Module } from '@nestjs/common';
import { DatabaseService } from './database.service.js';
import { TablesRepository } from './tables.repository.js';

@Module({
  providers: [DatabaseService, TablesRepository],
  exports: [TablesRepository],
})
export class PersistenceModule {}
