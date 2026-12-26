import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { SystemRegistry } from './core/system-registry.js';
import { loadProfiles } from './profiles/profile-loader.js';

@Module({
  providers: [
    {
      provide: SystemRegistry,
      inject: [ConfigService],
      // as especializações, como a de Vampiro, entram no primeiro mapa
      useFactory: (config: ConfigService<Env, true>) =>
        new SystemRegistry(new Map(), loadProfiles(config.get('PROFILES_DIR', { infer: true }))),
    },
  ],
  exports: [SystemRegistry],
})
export class SystemsModule {}
