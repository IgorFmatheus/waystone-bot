import { Injectable, Logger } from '@nestjs/common';
import { Context, type ContextOf, Once } from 'necord';

@Injectable()
export class ReadyListener {
  private readonly logger = new Logger(ReadyListener.name);

  @Once('clientReady')
  onReady(@Context() [client]: ContextOf<'clientReady'>) {
    this.logger.log(`Conectado ao Discord como ${client.user.tag}`);
  }
}
