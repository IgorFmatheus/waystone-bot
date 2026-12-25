import { Module } from '@nestjs/common';
import { DatabaseService } from './database.service.js';
import { LinksRepository } from './links.repository.js';
import { TablesRepository } from './tables.repository.js';

@Module({
  providers: [DatabaseService, TablesRepository, LinksRepository],
  exports: [TablesRepository, LinksRepository],
})
export class PersistenceModule {}
