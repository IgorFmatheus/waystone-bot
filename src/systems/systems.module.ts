import { Module } from '@nestjs/common';
import { SystemRegistry } from './core/system-registry.js';

@Module({
  // as especializações, como a de Vampiro, entram neste mapa
  providers: [{ provide: SystemRegistry, useValue: new SystemRegistry(new Map()) }],
  exports: [SystemRegistry],
})
export class SystemsModule {}
