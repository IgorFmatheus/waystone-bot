import { Module } from '@nestjs/common';
import { FoundryModule } from '../foundry/foundry.module.js';
import { PersistenceModule } from '../persistence/persistence.module.js';
import { SystemsModule } from '../systems/systems.module.js';
import { TableAdminService } from './worlds/table-admin.service.js';
import { WorldRegistrationService } from './worlds/world-registration.service.js';

@Module({
  imports: [FoundryModule, PersistenceModule, SystemsModule],
  providers: [WorldRegistrationService, TableAdminService],
  exports: [WorldRegistrationService, TableAdminService],
})
export class ApplicationModule {}
