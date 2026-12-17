import { ServerMessageType, type HordeStateData, type ServerMessage } from "../net/protocol.js";
import { HordeMatch, type HordeMatchOptions, type HordeMatchResult, type HordeParticipant } from "./match.js";
import { HordeQueue, type HordePending, type HordeQueueOptions, type HordeResolution, type HordeTicket } from "./queue.js";
import type { HordeChoice } from "./vote.js";

/**
 * Horda do servidor (mmo-docs [JOGO-42]): junta a fila ({@link HordeQueue}) e as partidas ({@link HordeMatch}) e manda as
 * mensagens de fila/aceite/estado. O que mexe em sessão, zona e conta (levar para a arena, prêmio, ranking, devolver ao
 * lobby) fica com quem hospeda ({@link HordeHost}, o `GameServer`). **Independente do Coliseu**: não importa nada de
 * `src/arena/`.
 *
 * As partidas **não** ficam na lista de zonas do servidor: o `join` comum não as acha; quem chama {@link tick} a cada
 * tick é o laço do `GameServer`.
 */

/** O que a Horda precisa de quem a hospeda. */
export interface HordeHost {
  /** Mensagem para um jogador (ignora se offline). */
  send(playerId: string, message: ServerMessage): void;
  /** Nome e envio de um jogador online para entrar na partida; `null` = não está mais online. */
  participantInfo(playerId: string): { readonly name: string; readonly send: (text: string) => void } | null;
  /** A partida começou: leva o jogador para a arena (sai do lobby, põe na zona da partida, `welcome` da Horda). */
  enterHorde(playerId: string, match: HordeMatch): void;
  /** A partida acabou: prêmio (se saiu), ranking, volta ao lobby de todos (online ou não) e `horde_result`. */
  finished(match: HordeMatch, result: HordeMatchResult): void;
}

/** Opções (os testes encurtam as janelas e os tempos). */
export interface HordeOptions extends HordeQueueOptions, HordeMatchOptions {}

/** Horda do servidor (ver o topo do arquivo). */
export class Horde {
  private readonly queue: HordeQueue;
  private readonly matches: Map<string, HordeMatch> = new Map();
  private readonly matchOfPlayer: Map<string, HordeMatch> = new Map();

  constructor(
    private readonly host: HordeHost,
    private readonly options: HordeOptions = {},
  ) {
    this.queue = new HordeQueue(options);
  }

  /** Partida em que `playerId` está, ou `undefined`. */
  matchOf(playerId: string): HordeMatch | undefined {
    return this.matchOfPlayer.get(playerId);
  }

  /** Partidas em andamento. */
  get activeMatches(): number {
    return this.matches.size;
  }

  /** `true` se `playerId` espera numa fila ou numa janela de aceite (ainda não numa partida). */
  isQueued(playerId: string): boolean {
    return this.queue.status(playerId).kind !== "none";
  }

  /** Quantas entradas esperam vaga na fila. */
  get waiting(): number {
    return this.queue.waitingCount;
  }

  /** Ids de quem está em fila ou numa janela de aceite (o lobby confere a cada segundo). */
  queuedPlayers(): string[] {
    return this.queue.players();
  }

  /**
   * Entra na fila: `leaderId` leva `memberIds` (solo: só ele). As condições de lobby/vivo/convidado/líder são de quem
   * chama. Já em fila, aceite ou partida = recusa.
   */
  join(leaderId: string, memberIds: readonly string[]): { readonly ok: boolean } {
    if (memberIds.some((id) => this.matchOf(id) !== undefined)) return { ok: false };
    return this.queue.join(leaderId, memberIds);
  }

  /** Sai da fila (botão, saiu do lobby, caiu). Na janela de aceite cancela a partida de todos, sem punição. */
  leaveQueue(playerId: string): void {
    const resolution: HordeResolution | null = this.queue.leave(playerId);
    if (resolution !== null) this.resolve(resolution);
  }

  /** Aceita a partida encontrada. `false` = não tinha partida encontrada. */
  accept(playerId: string): boolean {
    const result = this.queue.accept(playerId);
    if (result === "not_pending") return false;
    if (result === "waiting") {
      const status = this.queue.status(playerId);
      if (status.kind === "pending") this.sendAcceptStatus(status.pending);
      return true;
    }
    this.resolve(result);
    return true;
  }

  /** Recusa a partida encontrada (cancela para todos, sem punição). `false` = não tinha partida encontrada. */
  decline(playerId: string): boolean {
    const resolution: HordeResolution | null = this.queue.decline(playerId);
    if (resolution === null) return false;
    this.resolve(resolution);
    return true;
  }

  /** A arena de `playerId` abriu no cliente. */
  ready(playerId: string): void {
    this.matchOf(playerId)?.markReady(playerId);
  }

  /** Voto de `playerId`. `false` = sem partida ou sem votação aberta. */
  vote(playerId: string, choice: HordeChoice): boolean {
    return this.matchOf(playerId)?.castVote(playerId, choice) ?? false;
  }

  /** A conexão de `playerId` caiu: sai da fila (cancela o aceite) e, em partida, o corpo fica na arena. */
  disconnect(playerId: string): void {
    this.leaveQueue(playerId);
    this.matchOf(playerId)?.disconnect(playerId);
  }

  /** `playerId` voltou: as mensagens da partida passam a ir por `send`. Devolve a partida (ou `undefined`). */
  reconnect(playerId: string, send: (text: string) => void): HordeMatch | undefined {
    const match: HordeMatch | undefined = this.matchOf(playerId);
    if (match === undefined || !match.reconnect(playerId, send)) return undefined;
    return match;
  }

  /** Um tick: janelas de aceite vencidas, partidas novas e o tick de cada partida. */
  tick(nowMs: number): void {
    for (const resolution of this.queue.expire(nowMs)) this.resolve(resolution);
    for (const pending of this.queue.tryMatch(nowMs, this.matches.size)) this.announce(pending);
    for (const match of [...this.matches.values()]) match.tick();
  }

  /** `horde_state` de `match` para `playerId`. */
  static stateFor(match: HordeMatch, playerId: string): HordeStateData {
    return {
      phase: match.phase,
      wave: match.wave,
      secondsLeft: match.secondsLeft,
      monstersAlive: match.monstersAlive,
      monstersTotal: match.monstersTotal,
      myVote: match.voteOf(playerId),
      members: match.members(),
    };
  }

  /** Partida montada: "Partida encontrada" para todos do grupo. */
  private announce(pending: HordePending): void {
    const seconds: number = Math.max(1, Math.round((pending.deadlineMs - Date.now()) / 1000));
    for (const id of pending.ticket.memberIds) {
      this.host.send(id, { type: ServerMessageType.HordeFound, data: { seconds, total: pending.ticket.memberIds.length } });
    }
  }

  /** Quantos já aceitaram, para todos da partida encontrada. */
  private sendAcceptStatus(pending: HordePending): void {
    for (const id of pending.ticket.memberIds) {
      this.host.send(id, { type: ServerMessageType.HordeAcceptStatus, data: { accepted: pending.accepted.size, total: pending.ticket.memberIds.length } });
    }
  }

  /** Fim de uma janela de aceite: começa a partida ou avisa quem ficou (todos voltam ao lobby, sem punição). */
  private resolve(resolution: HordeResolution): void {
    if (resolution.kind === "start") {
      this.start(resolution.ticket);
      return;
    }
    const by: ReadonlySet<string> = new Set(resolution.by);
    for (const id of resolution.ticket.memberIds) {
      const reason = by.has(id) ? (resolution.reason === "left" ? "left" : "you_refused") : resolution.reason === "left" ? "left" : "other_refused";
      this.host.send(id, { type: ServerMessageType.HordeCancelled, data: { reason } });
    }
  }

  /** Todos aceitaram: cria a partida e leva cada um para a arena. */
  private start(ticket: HordeTicket): void {
    const id: string = `${ticket.id}_${Date.now().toString(36)}`;
    const participants: HordeParticipant[] = ticket.memberIds.map((memberId) => {
      const info = this.host.participantInfo(memberId);
      return { id: memberId, name: info?.name ?? memberId, send: info?.send ?? ((): void => {}) };
    });
    const match: HordeMatch = new HordeMatch(
      id,
      participants,
      {
        onState: (current): void => {
          for (const memberId of current.playerIds()) {
            this.host.send(memberId, { type: ServerMessageType.HordeState, data: Horde.stateFor(current, memberId) });
          }
        },
        onFinish: (result): void => {
          this.matches.delete(match.id);
          for (const memberId of match.playerIds()) if (this.matchOfPlayer.get(memberId) === match) this.matchOfPlayer.delete(memberId);
          this.host.finished(match, result);
        },
      },
      this.options,
    );
    this.matches.set(match.id, match);
    for (const participant of participants) {
      this.matchOfPlayer.set(participant.id, match);
      // Caiu entre o último aceite e agora: o corpo entra mesmo assim e fica parado; volta quando reconectar.
      if (this.host.participantInfo(participant.id) === null) match.disconnect(participant.id);
      else this.host.enterHorde(participant.id, match);
    }
  }
}
