import { Module } from '@nestjs/common';
import { FoundryConnections } from './foundry-connections.js';

@Module({
  providers: [FoundryConnections],
  exports: [FoundryConnections],
})
export class FoundryModule {}
