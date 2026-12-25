import 'reflect-metadata';
import { Logger, type LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

const LEVELS: LogLevel[] = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'];

function logLevels(): LogLevel[] {
  const index = LEVELS.indexOf((process.env.LOG_LEVEL ?? 'log') as LogLevel);
  return LEVELS.slice(0, index === -1 ? 4 : index + 1);
}

async function bootstrap() {
  // sem servidor HTTP: o bot só fala com o Discord e com o Foundry
  const app = await NestFactory.createApplicationContext(AppModule, { logger: logLevels() });
  app.enableShutdownHooks();
}

bootstrap().catch((error: unknown) => {
  new Logger('Bootstrap').fatal(error);
  // process.exit() com conexões ainda fechando derruba a libuv no Windows
  process.exitCode = 1;
});
