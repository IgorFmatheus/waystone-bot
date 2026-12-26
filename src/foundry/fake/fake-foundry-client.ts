import { randomUUID } from 'node:crypto';
import { Subject } from 'rxjs';
import { rollFormula, type Rng } from '../../dice/formula.js';
import {
  ActorNotFoundError,
  WorldOfflineError,
  type ActorChanges,
  type ActorData,
  type FoundryClient,
  type FoundryEvent,
  type FoundryUser,
  type RollCommand,
  type RollResult,
  type WorldStatus,
} from '../foundry-client.js';
import { sampleWorld, type FakeWorld } from './sample-world.js';

/** Usuário do Foundry com que o bot simulado entra; as mudanças dele vêm do próprio bot. */
export const FAKE_BOT_USER_ID = 'waystone-bot';

/** Cliente simulado: guarda o mundo em memória e rola os dados localmente. */
export class FakeFoundryClient implements FoundryClient {
  private readonly events = new Subject<FoundryEvent>();
  readonly events$ = this.events.asObservable();
  private online = true;

  constructor(
    private readonly world: FakeWorld = sampleWorld(),
    private readonly rng?: Rng,
  ) {}

  /** Simula algo que aconteceu no Foundry, como uma mensagem do mestre ou um combate. */
  emit(event: FoundryEvent): void {
    this.events.next(event);
  }

  /** Fecha ou abre o mundo simulado, como o mestre faria no Foundry. */
  setOnline(online: boolean): void {
    this.online = online;
    void this.getStatus().then((status) => {
      this.events.next({ type: 'status', status });
    });
  }

  async getStatus(): Promise<WorldStatus> {
    return {
      online: this.online,
      userId: FAKE_BOT_USER_ID,
      worldId: this.world.worldId,
      worldTitle: this.world.worldTitle,
      systemId: this.world.systemId,
    };
  }

  async getActor(actorId: string): Promise<ActorData> {
    return structuredClone(this.findActor(actorId));
  }

  async listUsers(): Promise<FoundryUser[]> {
    if (!this.online) throw new WorldOfflineError();
    return structuredClone(this.world.users);
  }

  async getTrackedAttributes(actorType: string): Promise<string[]> {
    if (!this.online) throw new WorldOfflineError();
    return [...(this.world.trackedAttributes[actorType] ?? [])];
  }

  async roll(req: RollCommand): Promise<RollResult> {
    this.findActor(req.actorId);
    const result = rollFormula(req.formula, this.rng);
    const chatMessageId = randomUUID();
    this.events.next({
      type: 'chatMessage',
      message: {
        id: chatMessageId,
        authorId: FAKE_BOT_USER_ID,
        speakerActorId: req.actorId,
        mode: req.mode,
        whisper: req.mode === 'publicroll' ? [] : ['gamemaster'],
        ...(req.flavor ? { flavor: req.flavor } : {}),
        content: '',
        rolls: [{ formula: result.formula, total: result.total, dice: result.dice }],
        fromBot: true,
      },
    });
    return { ...result, chatMessageId };
  }

  async updateActor(actorId: string, changes: ActorChanges): Promise<void> {
    const actor = this.findActor(actorId);
    for (const [path, value] of Object.entries(changes)) {
      const [root, ...rest] = path.split('.');
      if (root === 'system' && rest.length > 0) {
        setPath(actor.system, rest, value);
      } else if (path === 'name' && typeof value === 'string') {
        actor.name = value;
      } else {
        throw new Error(`Alteração não suportada no Foundry simulado: ${path}`);
      }
    }
    this.events.next({ type: 'actorUpdated', actorId, userId: FAKE_BOT_USER_ID });
  }

  private findActor(actorId: string): ActorData {
    if (!this.online) throw new WorldOfflineError();
    const actor = this.world.actors.find((a) => a.id === actorId);
    if (!actor) throw new ActorNotFoundError(actorId);
    return actor;
  }
}

function setPath(target: Record<string, unknown>, path: string[], value: unknown) {
  const last = path.at(-1);
  if (last === undefined) return;
  let node = target;
  for (const key of path.slice(0, -1)) {
    const next = node[key];
    if (typeof next !== 'object' || next === null) {
      node[key] = {};
    }
    node = node[key] as Record<string, unknown>;
  }
  node[last] = value;
}
