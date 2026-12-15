/**
 * Captura do castelo de um mapa ([JOGO-29], plano `mmo-docs/plans/plan-5/`): a máquina de estados da bandeira, sem
 * rede e sem a `Zone` (testável sozinha, como `guilds.ts`). A `Zone` alimenta com o que viu no tick e executa o que
 * ela manda (reviver os cavaleiros, trocar o dono).
 *
 * Fluxo: todos os cavaleiros mortos → a **bandeira** aparece; quem tem guilda (e não é a dona) chega a
 * {@link CASTLE_CAPTURE_RANGE} m dela e captura durante {@link CASTLE_CAPTURE_SECONDS} s. **Dar ou receber dano, sair do
 * alcance, morrer, perder a guilda ou a bandeira sumir** cancela a captura de quem foi afetado. Completou → a guilda
 * vira dona e **todos os cavaleiros renascem na hora**. Sem cavaleiro morrendo há {@link CASTLE_IDLE_RESET_SECONDS} s
 * (e algum morto) → os mortos renascem, a bandeira some e as capturas em andamento são canceladas.
 */
import { TICK_RATE_HZ } from "../sim/movement.js";

/** Tempo (s) que se fica na bandeira, sem dano, para capturar o castelo. Provisório ([JOGO-29]). */
export const CASTLE_CAPTURE_SECONDS = 30;
/** Distância máxima (m) do jogador ao ponto da bandeira para começar e manter a captura. Provisório. */
export const CASTLE_CAPTURE_RANGE = 2;
/** Segundos sem nenhum cavaleiro morrendo (havendo algum morto) até todos renascerem e a bandeira sumir. */
export const CASTLE_IDLE_RESET_SECONDS = 300;

/** O que a captura precisa saber de um jogador a cada consulta (a `Zone` monta). */
export interface CaptureView {
  readonly x: number;
  readonly z: number;
  readonly dead: boolean;
  /** Guilda dele agora; `null` = sem guilda. */
  readonly guildId: string | null;
  readonly guildTag: string | null;
}

/** Resposta de {@link CastleCapture.start}: `ok` ou o motivo da recusa. */
export type CaptureStartResult = "ok" | "dead" | "no_guild" | "owner" | "no_flag" | "far" | "busy";

/** O que o tick da captura manda a `Zone` fazer. */
export interface CaptureTickResult {
  /** Guilda que completou a captura neste tick (a `Zone` troca o dono e revive os cavaleiros), ou `null`. */
  readonly captured: { readonly guildId: string; readonly guildTag: string } | null;
  /** Os 5 min sem morte venceram: a `Zone` revive os cavaleiros. */
  readonly idleReset: boolean;
  /** Ids de quem teve a captura cancelada neste tick (sair do alcance, morrer, perder a guilda, bandeira sumir). */
  readonly cancelled: readonly string[];
}

/** Captura em andamento de um jogador. */
interface Capturing {
  readonly endTick: number;
  readonly guildId: string;
}

/** Estado da bandeira e das capturas de UM castelo. */
export class CastleCapture {
  /** Capturas em andamento por id de jogador (várias guildas podem tentar ao mesmo tempo). */
  private readonly capturing: Map<string, Capturing> = new Map();
  /** Tick em que o último cavaleiro morreu (ou -∞). */
  private lastDeathTick: number = Number.NEGATIVE_INFINITY;
  /** Quantos cavaleiros estavam mortos no tick anterior (para ver que alguém morreu agora). */
  private previousDead = 0;
  private readonly captureTicks: number;
  private readonly idleTicks: number;

  /**
   * @param flag ponto da bandeira (m, coordenadas do mapa).
   * @param captureSeconds duração da captura (padrão {@link CASTLE_CAPTURE_SECONDS}); testes encurtam.
   * @param idleSeconds espera sem mortes (padrão {@link CASTLE_IDLE_RESET_SECONDS}).
   */
  constructor(
    private readonly flag: { readonly x: number; readonly z: number },
    captureSeconds: number = CASTLE_CAPTURE_SECONDS,
    idleSeconds: number = CASTLE_IDLE_RESET_SECONDS,
  ) {
    this.captureTicks = Math.round(captureSeconds * TICK_RATE_HZ);
    this.idleTicks = Math.round(idleSeconds * TICK_RATE_HZ);
  }

  /** `true` se `playerId` está capturando agora. */
  isCapturing(playerId: string): boolean {
    return this.capturing.has(playerId);
  }

  /** Tick em que a captura de `playerId` termina, ou `null` (para a barra de 30 s do cliente). */
  captureEndTick(playerId: string): number | null {
    return this.capturing.get(playerId)?.endTick ?? null;
  }

  /** Quem está capturando agora (ids). */
  capturers(): readonly string[] {
    return [...this.capturing.keys()];
  }

  /**
   * Começa a captura de `playerId` no tick `tick`. Só com a bandeira ativa (`knightsAlive` = 0), vivo, com guilda
   * diferente da dona (`ownerGuildId`) e a até {@link CASTLE_CAPTURE_RANGE} m da bandeira.
   */
  start(playerId: string, view: CaptureView, ownerGuildId: string | null, knightsAlive: number, tick: number): CaptureStartResult {
    if (view.dead) return "dead";
    if (view.guildId === null) return "no_guild";
    if (view.guildId === ownerGuildId) return "owner";
    if (knightsAlive > 0) return "no_flag";
    if (this.capturing.has(playerId)) return "busy";
    if (Math.hypot(view.x - this.flag.x, view.z - this.flag.z) > CASTLE_CAPTURE_RANGE) return "far";
    this.capturing.set(playerId, { endTick: tick + this.captureTicks, guildId: view.guildId });
    return "ok";
  }

  /** Cancela a captura de `playerId` (o jogador desistiu ou saiu da zona). `true` se havia uma. */
  cancel(playerId: string): boolean {
    return this.capturing.delete(playerId);
  }

  /**
   * Dano de `sourceId` em `targetId` (qualquer um, jogador ou monstro): zera a captura de quem deu e de quem recebeu.
   * Devolve os ids cancelados.
   */
  onDamage(sourceId: string, targetId: string): readonly string[] {
    const cancelled: string[] = [];
    for (const id of [sourceId, targetId]) if (this.capturing.delete(id)) cancelled.push(id);
    return cancelled;
  }

  /** Limpa tudo (cavaleiros reviveram): sem capturas e sem relógio de morte. */
  reset(): void {
    this.capturing.clear();
    this.lastDeathTick = Number.NEGATIVE_INFINITY;
    this.previousDead = 0;
  }

  /**
   * Um tick. `knightsAlive`/`knightsTotal` vêm da zona; `view` devolve o estado atual de um jogador (`undefined` =
   * saiu da zona). Devolve o que a zona deve fazer. Depois de `captured` ou `idleReset` a zona revive os cavaleiros e a
   * captura já está zerada.
   */
  tick(tick: number, knightsAlive: number, knightsTotal: number, view: (playerId: string) => CaptureView | undefined): CaptureTickResult {
    const dead: number = knightsTotal - knightsAlive;
    if (dead > this.previousDead) this.lastDeathTick = tick;
    this.previousDead = dead;
    // Passou muito tempo sem morte: tudo volta ao começo.
    if (dead > 0 && tick - this.lastDeathTick >= this.idleTicks) {
      const cancelled: string[] = [...this.capturing.keys()];
      this.reset();
      return { captured: null, idleReset: true, cancelled };
    }
    const cancelled: string[] = [];
    let captured: { guildId: string; guildTag: string } | null = null;
    let winner = "";
    for (const [playerId, capture] of [...this.capturing]) {
      const player: CaptureView | undefined = view(playerId);
      if (
        knightsAlive > 0 ||
        player === undefined ||
        player.dead ||
        player.guildId !== capture.guildId ||
        Math.hypot(player.x - this.flag.x, player.z - this.flag.z) > CASTLE_CAPTURE_RANGE
      ) {
        this.capturing.delete(playerId);
        cancelled.push(playerId);
      } else if (tick >= capture.endTick && captured === null) {
        captured = { guildId: capture.guildId, guildTag: player.guildTag ?? "" };
        winner = playerId;
      }
    }
    if (captured !== null) {
      cancelled.push(...[...this.capturing.keys()].filter((id) => id !== winner));
      this.reset();
    }
    return { captured, idleReset: false, cancelled };
  }
}
