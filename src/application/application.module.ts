import { Module } from '@nestjs/common';
import { FoundryModule } from '../foundry/foundry.module.js';
import { PersistenceModule } from '../persistence/persistence.module.js';
import { SystemsModule } from '../systems/systems.module.js';
import { WorldRegistrationService } from './worlds/world-registration.service.js';

@Module({
  imports: [FoundryModule, PersistenceModule, SystemsModule],
  providers: [WorldRegistrationService],
  exports: [WorldRegistrationService],
})
export class ApplicationModule {}
