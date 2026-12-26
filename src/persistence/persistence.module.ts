import { Module } from '@nestjs/common';
import { AuditRepository } from './audit.repository.js';
import { CharacterThreadsRepository } from './character-threads.repository.js';
import { DatabaseService } from './database.service.js';
import { LinksRepository } from './links.repository.js';
import { TablesRepository } from './tables.repository.js';

@Module({
  providers: [
    DatabaseService,
    TablesRepository,
    LinksRepository,
    CharacterThreadsRepository,
    AuditRepository,
  ],
  exports: [TablesRepository, LinksRepository, CharacterThreadsRepository, AuditRepository],
})
export class PersistenceModule {}
