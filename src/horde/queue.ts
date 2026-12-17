/**
 * Fila da Horda (mmo-docs [JOGO-42], plans/plan-6/spec.md "Menu e fila"). Regras puras: o relógio (`nowMs`) vem de fora e
 * ninguém aqui manda mensagem — quem usa (a `Horde`) avisa os jogadores pelo que cada método devolve.
 *
 * - **Solo ou grupo:** quem puxa a fila é um jogador (o líder, no caso de grupo) e leva os `members` junto. Não espera
 *   outros grupos: a "Partida encontrada" abre na hora (assim que {@link HordeQueue.tryMatch} roda e há vaga).
 * - **Aceite de todos:** cada membro tem {@link HORDE_ACCEPT_WINDOW_MS} para aceitar; só começa com todos aceitos.
 * - **Sem punição:** recusa, estouro dos 15 s ou sair do lobby **cancela tudo**, todo mundo fica no lobby e ninguém é
 *   bloqueado nem volta para a fila.
 * - Um jogador só está em uma entrada por vez. (Coliseu OU Horda é regra do `GameServer`, que consulta as duas filas.)
 * - No máximo {@link HORDE_MAX_ACTIVE_MATCHES} partidas ao mesmo tempo (contando as em aceite); acima disso espera.
 */

/** Janela "Partida encontrada — Aceitar / Recusar", em ms. */
export const HORDE_ACCEPT_WINDOW_MS = 15_000;
/** Partidas simultâneas da Horda (VPS pequena, [DEPLOY-01]); acima disso a fila espera. */
export const HORDE_MAX_ACTIVE_MATCHES = 10;

/** Quem entrou junto na fila: o líder (quem puxou) e todos os membros (inclusive ele). */
export interface HordeTicket {
  readonly id: string;
  readonly leaderId: string;
  readonly memberIds: readonly string[];
}

/** Partida encontrada, esperando todos aceitarem. */
export interface HordePending {
  readonly ticket: HordeTicket;
  /** Até quando dá para aceitar (ms). */
  readonly deadlineMs: number;
  /** Quem já aceitou. */
  readonly accepted: Set<string>;
}

/** Por que não entrou na fila. */
export type HordeJoinFailure = "already_queued";

/** Resultado de entrar na fila. */
export type HordeJoinResult = { readonly ok: true } | { readonly ok: false; readonly reason: HordeJoinFailure };

/** Como terminou uma janela de aceite (ou uma espera). */
export type HordeResolution =
  /** Todos aceitaram: a partida começa com estes membros. */
  | { readonly kind: "start"; readonly ticket: HordeTicket }
  /** Caiu: `by` = quem recusou, não respondeu ou saiu (os outros só voltam ao lobby). */
  | { readonly kind: "cancel"; readonly ticket: HordeTicket; readonly by: readonly string[]; readonly reason: "declined" | "timeout" | "left" };

/** Onde um jogador está na fila. */
export type HordeStatus =
  | { readonly kind: "none" }
  | { readonly kind: "queued"; readonly ticket: HordeTicket }
  | { readonly kind: "pending"; readonly pending: HordePending };

/** Opções (os testes encurtam os tempos). */
export interface HordeQueueOptions {
  readonly acceptWindowMs?: number;
  readonly maxActiveMatches?: number;
}

/** Fila da Horda (ver o topo do arquivo). */
export class HordeQueue {
  private readonly waiting: HordeTicket[] = [];
  private readonly pending: Map<string, HordePending> = new Map();
  /** Entrada (esperando ou em aceite) de cada jogador. */
  private readonly ticketOf: Map<string, HordeTicket> = new Map();
  private nextId: number = 1;
  private readonly acceptWindowMs: number;
  private readonly maxActiveMatches: number;

  constructor(options: HordeQueueOptions = {}) {
    this.acceptWindowMs = options.acceptWindowMs ?? HORDE_ACCEPT_WINDOW_MS;
    this.maxActiveMatches = options.maxActiveMatches ?? HORDE_MAX_ACTIVE_MATCHES;
  }

  /**
   * `leaderId` entra na fila levando `memberIds` (solo: só ele; grupo: todos, ele incluído). Recusa se algum deles já
   * está em fila/aceite. As outras condições (lobby, vivo, é o líder, convidado) são de quem chama.
   */
  join(leaderId: string, memberIds: readonly string[]): HordeJoinResult {
    const members: string[] = memberIds.includes(leaderId) ? [...memberIds] : [leaderId, ...memberIds];
    if (members.some((id) => this.ticketOf.has(id))) return { ok: false, reason: "already_queued" };
    const ticket: HordeTicket = { id: `h${this.nextId++}`, leaderId, memberIds: members };
    this.waiting.push(ticket);
    for (const id of members) this.ticketOf.set(id, ticket);
    return { ok: true };
  }

  /** Onde `playerId` está. */
  status(playerId: string): HordeStatus {
    const ticket: HordeTicket | undefined = this.ticketOf.get(playerId);
    if (ticket === undefined) return { kind: "none" };
    const pending: HordePending | undefined = this.pending.get(ticket.id);
    return pending === undefined ? { kind: "queued", ticket } : { kind: "pending", pending };
  }

  /** Ids de todos que esperam ou estão numa janela de aceite (a praça confere a cada segundo). */
  players(): string[] {
    return [...this.ticketOf.keys()];
  }

  /** Quantas entradas esperam vaga (ainda sem "Partida encontrada"). */
  get waitingCount(): number {
    return this.waiting.length;
  }

  /**
   * Abre a janela de aceite das entradas que esperam, por ordem de chegada, enquanto couberem
   * (`activeMatches` = partidas em andamento; as em aceite contam aqui dentro). Devolve as novas (quem chama manda
   * "Partida encontrada").
   */
  tryMatch(nowMs: number, activeMatches: number): HordePending[] {
    const created: HordePending[] = [];
    while (this.waiting.length > 0 && activeMatches + this.pending.size < this.maxActiveMatches) {
      const ticket: HordeTicket | undefined = this.waiting.shift();
      if (ticket === undefined) break;
      const pending: HordePending = { ticket, deadlineMs: nowMs + this.acceptWindowMs, accepted: new Set() };
      this.pending.set(ticket.id, pending);
      created.push(pending);
    }
    return created;
  }

  /**
   * `playerId` aceitou. Idempotente. Todos aceitaram → `start`; senão `waiting`. Fora de uma janela: `not_pending`.
   */
  accept(playerId: string): HordeResolution | "waiting" | "not_pending" {
    const pending: HordePending | undefined = this.pendingOf(playerId);
    if (pending === undefined) return "not_pending";
    pending.accepted.add(playerId);
    if (pending.ticket.memberIds.some((id) => !pending.accepted.has(id))) return "waiting";
    this.close(pending.ticket);
    return { kind: "start", ticket: pending.ticket };
  }

  /** `playerId` recusou a partida encontrada: cancela tudo, sem punição. Fora de uma janela: `null`. */
  decline(playerId: string): HordeResolution | null {
    const pending: HordePending | undefined = this.pendingOf(playerId);
    if (pending === undefined) return null;
    this.close(pending.ticket);
    return { kind: "cancel", ticket: pending.ticket, by: [playerId], reason: "declined" };
  }

  /**
   * `playerId` saiu (botão, saiu do lobby, desconectou): a entrada dele inteira cai. Esperando vaga: some da fila; em
   * aceite: a partida cai. Fora da fila: `null`.
   */
  leave(playerId: string): HordeResolution | null {
    const ticket: HordeTicket | undefined = this.ticketOf.get(playerId);
    if (ticket === undefined) return null;
    this.close(ticket);
    return { kind: "cancel", ticket, by: [playerId], reason: "left" };
  }

  /** Janelas de aceite vencidas: quem não aceitou é o motivo. Chamar a cada tick. */
  expire(nowMs: number): HordeResolution[] {
    const resolutions: HordeResolution[] = [];
    for (const pending of [...this.pending.values()]) {
      if (nowMs < pending.deadlineMs) continue;
      this.close(pending.ticket);
      const missing: string[] = pending.ticket.memberIds.filter((id) => !pending.accepted.has(id));
      resolutions.push({ kind: "cancel", ticket: pending.ticket, by: missing, reason: "timeout" });
    }
    return resolutions;
  }

  private pendingOf(playerId: string): HordePending | undefined {
    const ticket: HordeTicket | undefined = this.ticketOf.get(playerId);
    return ticket === undefined ? undefined : this.pending.get(ticket.id);
  }

  /** Tira a entrada de tudo (começou ou caiu). */
  private close(ticket: HordeTicket): void {
    this.pending.delete(ticket.id);
    const index: number = this.waiting.indexOf(ticket);
    if (index >= 0) this.waiting.splice(index, 1);
    for (const id of ticket.memberIds) if (this.ticketOf.get(id) === ticket) this.ticketOf.delete(id);
  }
}
