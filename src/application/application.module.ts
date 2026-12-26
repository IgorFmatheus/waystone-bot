import { Module } from '@nestjs/common';
import { FoundryModule } from '../foundry/foundry.module.js';
import { PersistenceModule } from '../persistence/persistence.module.js';
import { SystemsModule } from '../systems/systems.module.js';
import { CharacterService } from './characters/character.service.js';
import { ActionService } from './actions/action.service.js';
import { SheetImageService } from './characters/sheet-image.service.js';
import { HistoryService } from './history/history.service.js';
import { ResourceService } from './resources/resource.service.js';
import { RollService } from './rolls/roll.service.js';
import { MaintenanceService } from './maintenance.service.js';
import { WorldQueue } from './world-queue.js';
import { LinkService } from './links/link.service.js';
import { TableAdminService } from './worlds/table-admin.service.js';
import { WorldRegistrationService } from './worlds/world-registration.service.js';

@Module({
  imports: [FoundryModule, PersistenceModule, SystemsModule],
  providers: [
    WorldRegistrationService,
    TableAdminService,
    LinkService,
    CharacterService,
    WorldQueue,
    HistoryService,
    MaintenanceService,
    ActionService,
    SheetImageService,
    RollService,
    ResourceService,
  ],
  exports: [
    WorldRegistrationService,
    TableAdminService,
    LinkService,
    CharacterService,
    RollService,
    ResourceService,
    HistoryService,
    ActionService,
    SheetImageService,
  ],
})
export class ApplicationModule {}
