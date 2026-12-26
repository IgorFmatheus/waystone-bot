import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { SystemRegistry } from './core/system-registry.js';
import { loadProfiles } from './profiles/profile-loader.js';
import { VampireAdapter } from './wod5e/vampire-adapter.js';

@Module({
  providers: [
    {
      provide: SystemRegistry,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new SystemRegistry(
          new Map([
            [
              VampireAdapter.SYSTEM_ID,
              (foundry) => new VampireAdapter(foundry, VampireAdapter.SYSTEM_ID),
            ],
          ]),
          loadProfiles(config.get('PROFILES_DIR', { infer: true })),
        ),
    },
  ],
  exports: [SystemRegistry],
})
export class SystemsModule {}
