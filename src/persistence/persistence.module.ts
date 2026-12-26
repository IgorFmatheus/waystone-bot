import { Module } from '@nestjs/common';
import { HistoryRepository } from './history.repository.js';
import { MirroredMessagesRepository } from './mirrored-messages.repository.js';
import { SheetCacheRepository } from './sheet-cache.repository.js';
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
    SheetCacheRepository,
    MirroredMessagesRepository,
    HistoryRepository,
  ],
  exports: [
    TablesRepository,
    LinksRepository,
    CharacterThreadsRepository,
    AuditRepository,
    SheetCacheRepository,
    MirroredMessagesRepository,
    HistoryRepository,
  ],
})
export class PersistenceModule {}
