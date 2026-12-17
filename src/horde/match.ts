import { TICK_RATE_HZ } from "../sim/movement.js";
import { Zone } from "../zones/Zone.js";
import { HordeVote, type HordeChoice } from "./vote.js";
import {
  COUNTDOWN_NEXT,
  COUNTDOWN_START,
  HORDE_RADIUS,
  HORDE_SIZE,
  HORDE_VOTE_EVERY,
  LOADING_SECONDS,
  VOTE_SECONDS,
  hordeMonsters,
  isVoteWave,
} from "./waves.js";

/**
 * Uma partida da Horda (mmo-docs [JOGO-42], plans/plan-6/spec.md "Partida") sobre uma {@link Zone} de Horda só dela. Quem
 * cria (a `Horde`) chama {@link HordeMatch.tick} a cada tick do servidor e recebe os avisos por {@link HordeMatchHooks};
 * a partida não conhece WebSocket nem conta. Quem põe cada jogador na zona (`zone.join`, com o inventário real da conta)
 * é o `GameServer`; aqui só se comanda.
 *
 * Fases: **carregamento** (até {@link LOADING_SECONDS} s esperando todos abrirem a arena e mandarem `horde_ready`; senão a
 * partida é **cancelada**, sem prêmio nem ranking) → **contagem** (5-4-3-2-1 antes da horda 1; 3-2-1 entre as hordas; os
 * mortos voltam cheios no começo dela) → **horda** (os 20 monstros nascem de uma vez; acaba quando o último morre ou
 * quando todos os jogadores estão mortos) → **votação** (só ao limpar a horda 5, 10, 15...; {@link VOTE_SECONDS} s) →
 * contagem da horda seguinte … → **fim**.
 *
 * Fim: `left` (a votação mandou sair: todos saem **com** o prêmio da horda limpa), `wiped` (todos mortos: "Finalizado",
 * ninguém ganha nada, mas a horda alcançada vale para o ranking) ou `cancelled` (carregamento estourou).
 *
 * Queda de conexão: o corpo fica parado na arena, **sem prazo**; ao voltar ({@link reconnect}) continua (morto espera a
 * próxima horda). Não existe "sair da partida": só pela votação ou com todos mortos.
 */

/** Fase da partida. ATENÇÃO: strings iguais às de `horde_state.phase` (mmo-client/scripts/horde/horde_data.gd). */
export type HordePhase = "loading" | "countdown" | "wave" | "vote" | "over";

/** Como a partida terminou. */
export type HordeOutcome = "left" | "wiped" | "cancelled";

/** Um jogador da partida. */
export interface HordeParticipant {
  readonly id: string;
  /** Nome exibido (username). */
  readonly name: string;
  /** Envia uma mensagem já serializada a ele (troca na reconexão, {@link HordeMatch.reconnect}). */
  readonly send: (text: string) => void;
}

/** Fim da partida. */
export interface HordeMatchResult {
  readonly matchId: string;
  readonly outcome: HordeOutcome;
  /** Horda alcançada (a que estava em jogo; no `left`, a que foi limpa e dá o prêmio). */
  readonly wave: number;
  /** Quando acabou (ms desde 1970): "quem chegou primeiro" do ranking. */
  readonly endedAtMs: number;
  /** Todos os jogadores da partida (inclusive os offline). */
  readonly members: ReadonlyArray<{ readonly id: string; readonly name: string }>;
}

/** Avisos da partida para quem a criou. */
export interface HordeMatchHooks {
  /** Mudou o que a tela mostra (fase, horda, monstros vivos, contagem, votos, mortos): manda `horde_state` a todos. */
  onState(match: HordeMatch): void;
  /** A partida acabou: quem guarda as contas dá o prêmio, grava a corrida e devolve todos ao lobby. */
  onFinish(result: HordeMatchResult): void;
}

/** Opções (os testes trocam o sorteio, encurtam a arena e os tempos). */
export interface HordeMatchOptions {
  /** Sorteio 0 a <1. Padrão `Math.random`. */
  readonly random?: () => number;
  /** Raio da arena (m). Padrão {@link HORDE_RADIUS}. */
  readonly radius?: number;
  readonly loadingSeconds?: number;
  readonly countdownStartSeconds?: number;
  readonly countdownNextSeconds?: number;
  readonly voteSeconds?: number;
  /** Relógio (ms desde 1970) do fim da partida. Padrão `Date.now`. */
  readonly now?: () => number;
  /** Monstros por horda (os testes pela rede usam poucos ou nenhum). Padrão {@link HORDE_SIZE}. */
  readonly monstersPerWave?: number;
  /** A votação abre de quantas em quantas hordas (os testes encurtam). Padrão {@link HORDE_VOTE_EVERY}. */
  readonly voteEvery?: number;
}

/** Raio (m) do círculo onde os jogadores nascem, no centro. */
const SPAWN_CIRCLE_RADIUS = 4;

/** Ticks de `seconds` segundos. */
const ticks = (seconds: number): number => Math.round(seconds * TICK_RATE_HZ);

/** Estado de um jogador dentro da partida. */
interface MatchPlayer {
  readonly id: string;
  readonly name: string;
  /** Para onde vão as mensagens dele agora (vazio enquanto offline). */
  send: (text: string) => void;
  /** `true` = a conexão caiu (o corpo continua na arena). */
  offline: boolean;
  /** Já abriu a arena e mandou `horde_ready` (só conta no carregamento). */
  ready: boolean;
}

/** Uma partida da Horda (ver o topo do arquivo). */
export class HordeMatch {
  /** A instância da arena (só os jogadores da partida e os monstros da horda). */
  readonly zone: Zone;
  private readonly players: Map<string, MatchPlayer> = new Map();
  private currentPhase: HordePhase = "loading";
  /** Tick da zona em que a fase atual acaba (loading, contagem, votação). */
  private phaseEndTick: number;
  /** Horda em jogo (ou a próxima, na contagem). Começa em 1. */
  private currentWave: number = 1;
  /** Votação aberta (só na fase `vote`). */
  private vote: HordeVote | null = null;
  /** Assinatura do último estado enviado (só manda `horde_state` quando muda). */
  private lastSignature: string = "";
  private readonly random: () => number;
  private readonly radius: number;
  private readonly loadingSeconds: number;
  private readonly countdownStartSeconds: number;
  private readonly countdownNextSeconds: number;
  private readonly voteSeconds: number;
  private readonly now: () => number;
  private readonly size: number;
  private readonly voteEvery: number;

  constructor(
    readonly id: string,
    participants: readonly HordeParticipant[],
    private readonly hooks: HordeMatchHooks,
    options: HordeMatchOptions = {},
  ) {
    this.random = options.random ?? Math.random;
    this.radius = options.radius ?? HORDE_RADIUS;
    this.loadingSeconds = options.loadingSeconds ?? LOADING_SECONDS;
    this.countdownStartSeconds = options.countdownStartSeconds ?? COUNTDOWN_START;
    this.countdownNextSeconds = options.countdownNextSeconds ?? COUNTDOWN_NEXT;
    this.voteSeconds = options.voteSeconds ?? VOTE_SECONDS;
    this.now = options.now ?? Date.now;
    this.size = options.monstersPerWave ?? HORDE_SIZE;
    this.voteEvery = options.voteEvery ?? HORDE_VOTE_EVERY;
    this.zone = new Zone({
      id: `horde_${id}`,
      halfSize: this.radius + 1,
      maxPlayers: participants.length,
      spawnRadius: SPAWN_CIRCLE_RADIUS,
      pvp: false,
      dummies: [],
      horde: { radius: this.radius },
    });
    this.zone.random = this.random;
    for (const participant of participants) {
      this.players.set(participant.id, { id: participant.id, name: participant.name, send: participant.send, offline: false, ready: false });
    }
    this.phaseEndTick = this.zone.tickNumber + ticks(this.loadingSeconds);
  }

  /** Fase atual. */
  get phase(): HordePhase {
    return this.currentPhase;
  }

  /** Horda em jogo (na contagem, a que vai começar). */
  get wave(): number {
    return this.currentWave;
  }

  /** Segundos até a fase atual acabar (arredondado para cima); 0 na horda (sem relógio) e no fim. */
  get secondsLeft(): number {
    if (this.currentPhase === "wave" || this.currentPhase === "over") return 0;
    return Math.max(0, Math.ceil((this.phaseEndTick - this.zone.tickNumber) / TICK_RATE_HZ));
  }

  /** Monstros vivos da horda em jogo. */
  get monstersAlive(): number {
    return this.currentPhase === "wave" ? this.zone.aliveMonsterIds().length : 0;
  }

  /** Monstros de uma horda ({@link HORDE_SIZE}). */
  get monstersTotal(): number {
    return this.size;
  }

  /** Os jogadores da partida (placar e lista da votação). */
  members(): Array<{ readonly id: string; readonly name: string; readonly dead: boolean; readonly offline: boolean; readonly voted: boolean }> {
    return [...this.players.values()].map((player) => ({
      id: player.id,
      name: player.name,
      dead: this.zone.hasPlayer(player.id) && !this.zone.isAlive(player.id),
      offline: player.offline,
      voted: this.vote?.votes().has(player.id) ?? false,
    }));
  }

  /** Ids de todos os jogadores da partida (inclusive os offline). */
  playerIds(): string[] {
    return [...this.players.keys()];
  }

  /** `true` se `id` é desta partida. */
  has(id: string): boolean {
    return this.players.has(id);
  }

  /**
   * Quem envia as mensagens da zona a `id` (vai em `ZoneMember.send`): sempre o `send` de agora, então a troca na
   * reconexão vale sem recriar o membro.
   */
  sendFor(id: string): (text: string) => void {
    return (text: string): void => this.players.get(id)?.send(text);
  }

  /**
   * `id` abriu a arena (cena pronta). Só vale no carregamento; quando todos estão prontos começa a contagem 5-1.
   * Repetido ou fora do carregamento: nada.
   */
  markReady(id: string): void {
    const player: MatchPlayer | undefined = this.players.get(id);
    if (player === undefined || this.currentPhase !== "loading") return;
    player.ready = true;
    if ([...this.players.values()].some((other) => !other.ready)) return;
    this.startCountdown(1, this.countdownStartSeconds);
  }

  /** Voto de `id` na votação aberta (`null` = não votou ou sem votação). */
  voteOf(id: string): HordeChoice | null {
    return this.vote?.votes().get(id) ?? null;
  }

  /** Voto de `id` na votação aberta. `false` se não há votação ou ele não é membro. */
  castVote(id: string, choice: HordeChoice): boolean {
    if (this.currentPhase !== "vote" || this.vote === null) return false;
    const accepted: boolean = this.vote.cast(id, choice);
    if (accepted) this.afterVote();
    return accepted;
  }

  /** Caiu a conexão de `id`: o corpo fica na arena (sem prazo para voltar). */
  disconnect(id: string): void {
    const player: MatchPlayer | undefined = this.players.get(id);
    if (player === undefined || player.offline) return;
    player.offline = true;
    player.send = (): void => {};
    // Quem cai no carregamento não trava os outros além do prazo; a votação não espera por ele.
    if (this.currentPhase === "vote") this.afterVote();
  }

  /** `id` voltou: as mensagens passam a ir por `send`. `false` se não é da partida. */
  reconnect(id: string, send: (text: string) => void): boolean {
    const player: MatchPlayer | undefined = this.players.get(id);
    if (player === undefined) return false;
    player.offline = false;
    player.send = send;
    this.lastSignature = "";
    return true;
  }

  /** Um tick: simula a arena e avança a fase. */
  tick(): void {
    if (this.currentPhase === "over") return;
    this.zone.tick();
    const now: number = this.zone.tickNumber;
    switch (this.currentPhase) {
      case "loading":
        // Alguém não carregou a tempo: cancela para todos (sem prêmio, ranking nem punição).
        if (now >= this.phaseEndTick) this.finish("cancelled");
        break;
      case "countdown":
        if (now >= this.phaseEndTick) this.startWave();
        break;
      case "wave":
        if (this.allDead()) this.finish("wiped");
        else if (this.zone.aliveMonsterIds().length === 0) this.waveCleared();
        break;
      case "vote":
        if (now >= this.phaseEndTick) this.closeVote();
        break;
    }
    this.notifyIfChanged();
  }

  /** Todos os jogadores da partida estão mortos (quem ainda não entrou na zona não conta como vivo). */
  private allDead(): boolean {
    for (const player of this.players.values()) if (this.zone.isAlive(player.id)) return false;
    return true;
  }

  /** Começa a contagem da horda `wave`: os mortos voltam cheios e ela dura `seconds` s. */
  private startCountdown(wave: number, seconds: number): void {
    this.zone.reviveDead(this.playerIds());
    this.currentWave = wave;
    this.currentPhase = "countdown";
    this.phaseEndTick = this.zone.tickNumber + ticks(seconds);
    this.vote = null;
  }

  /** Acabou a contagem: os 20 monstros da horda nascem na borda de uma vez. */
  private startWave(): void {
    this.zone.addDummies(hordeMonsters(this.currentWave, this.radius, this.random, this.size));
    this.currentPhase = "wave";
  }

  /** O último monstro morreu: votação (hordas 5, 10, 15...) ou contagem 3-2-1 da horda seguinte. */
  private waveCleared(): void {
    this.zone.clearMonsters();
    if (isVoteWave(this.currentWave, this.voteEvery)) {
      this.vote = new HordeVote(this.playerIds());
      this.currentPhase = "vote";
      this.phaseEndTick = this.zone.tickNumber + ticks(this.voteSeconds);
      return;
    }
    this.startCountdown(this.currentWave + 1, this.countdownNextSeconds);
  }

  /** `true` quando todos os membros online já votaram (fecha antes do prazo). */
  private afterVote(): void {
    if (this.vote === null) return;
    const online: Set<string> = new Set([...this.players.values()].filter((player) => !player.offline).map((player) => player.id));
    if (this.vote.isComplete(online)) this.closeVote();
  }

  /** Fecha a votação: sair (fim com prêmio) ou ficar (contagem da horda seguinte). */
  private closeVote(): void {
    if (this.vote === null) return;
    const outcome = this.vote.resolve();
    if (outcome === "leave") this.finish("left");
    else this.startCountdown(this.currentWave + 1, this.countdownNextSeconds);
  }

  /** Acaba a partida e avisa quem criou. */
  private finish(outcome: HordeOutcome): void {
    this.currentPhase = "over";
    this.vote = null;
    this.zone.clearMonsters();
    this.notifyIfChanged();
    this.hooks.onFinish({
      matchId: this.id,
      outcome,
      wave: this.currentWave,
      endedAtMs: this.now(),
      members: [...this.players.values()].map((player) => ({ id: player.id, name: player.name })),
    });
  }

  /** Manda `horde_state` só quando algo que a tela mostra mudou. */
  private notifyIfChanged(): void {
    const dead: number = this.members().filter((member) => member.dead).length;
    const signature = [this.currentPhase, this.currentWave, this.monstersAlive, this.secondsLeft, this.vote?.voted ?? 0, dead].join("|");
    if (signature === this.lastSignature) return;
    this.lastSignature = signature;
    this.hooks.onState(this);
  }
}
