import { Module } from '@nestjs/common';
import { CharacterThreadsRepository } from './character-threads.repository.js';
import { DatabaseService } from './database.service.js';
import { LinksRepository } from './links.repository.js';
import { TablesRepository } from './tables.repository.js';

@Module({
  providers: [DatabaseService, TablesRepository, LinksRepository, CharacterThreadsRepository],
  exports: [TablesRepository, LinksRepository, CharacterThreadsRepository],
})
export class PersistenceModule {}
