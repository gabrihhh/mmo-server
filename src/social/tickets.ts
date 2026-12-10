/**
 * Tickets dentro do jogo ([SOC-10]): o jogador relata um bug ou dá uma ideia (tipo + título + descrição) pelo Menu →
 * Tickets (só no celular; no PC/Mac fica o suporte da Steam). Cada um tem no máximo {@link MAX_OPEN_TICKETS} abertos
 * ou em andamento; fechar libera a vaga. Quem atende é a equipe: moderadores (flag `moderator` na conta, ligada direto
 * no banco) e o admin (flag `admin` na conta, presa ao `playerId`). A equipe vê todos, marca "Em andamento" e fecha com UMA
 * resposta final (sem conversa). Fechado continua aparecendo para o jogador por {@link CLOSED_VISIBLE_MS} e depois
 * some da lista (no banco fica para sempre).
 *
 * Como o Mercado ([JOGO-25]): os tickets que ainda aparecem ficam na memória do servidor e são gravados no banco a cada
 * mudança (coleção `tickets`). Regras puras aqui; quem confere quem é da equipe e manda as mensagens é o `GameServer`.
 */

/** Tickets abertos/em andamento por jogador (decisão do dono, 2026-12-08). */
export const MAX_OPEN_TICKETS = 3;
/** Título: de 1 a 60 caracteres. */
export const TICKET_TITLE_MAX = 60;
/** Descrição do jogador e resposta final da equipe: de 1 a 1000 caracteres. */
export const TICKET_TEXT_MAX = 1000;
/** Texto do aparelho que o cliente manda (modelo e versão do Android): até 120 caracteres. */
export const TICKET_DEVICE_MAX = 120;
/** Quanto tempo (ms) um ticket fechado continua na lista do jogador e da equipe: 7 dias. */
export const CLOSED_VISIBLE_MS = 7 * 24 * 3600 * 1000;
/** Tipo do ticket. ATENÇÃO: espelho em mmo-client/scripts/network/ticket_info.gd (KIND_*). */
export type TicketKind = "bug" | "idea";
/** Estado do ticket. ATENÇÃO: espelho em mmo-client/scripts/network/ticket_info.gd (STATUS_*). */
export type TicketStatus = "open" | "in_progress" | "closed";

/** `true` se [value] é um {@link TicketKind}. */
export function isTicketKind(value: unknown): value is TicketKind {
  return value === "bug" || value === "idea";
}

/** O que o servidor anota sozinho ao abrir o ticket (ajuda a achar o bug). */
export interface TicketContext {
  /** Texto do aparelho mandado pelo cliente (modelo, Android); "" = não disse. Não é confiável: só informativo. */
  readonly device: string;
  /** Plataforma e versão do pacote do jogo ([INFRA-08]); "" / 0 = não disse (dev). */
  readonly platform: string;
  readonly pack: number;
  /** Zona e posição (metros) em que estava; zona "" = fora de zona (ainda entrando). */
  readonly zone: string;
  readonly x: number;
  readonly z: number;
}

/** Um ticket, como fica no banco. */
export interface Ticket {
  readonly id: string;
  readonly playerId: string;
  /** Username de quem abriu; muda se ele trocar de nome ([JOGO-38], {@link Tickets.renamePlayer}). */
  readonly playerName: string;
  readonly kind: TicketKind;
  readonly title: string;
  readonly text: string;
  readonly context: TicketContext;
  readonly status: TicketStatus;
  readonly createdAt: number;
  /** Quando foi marcado "Em andamento" (ms); `null` = ainda não. */
  readonly progressAt: number | null;
  /** Fechamento: quando (ms), a resposta final e quem respondeu; `null` enquanto não fechou. */
  readonly closedAt: number | null;
  readonly reply: string | null;
  readonly staffName: string | null;
  /** O jogador já viu a resposta (aviso ao vivo, ao entrar ou abrindo a lista). */
  readonly seen: boolean;
}

/**
 * Limpa um texto do jogador/equipe: tira os caracteres de controle (menos a quebra de linha, se [multiline]), troca
 * espaços repetidos por um e corta as pontas. `null` se ficou vazio ou passou de [max] caracteres.
 */
export function cleanTicketText(raw: string, max: number, multiline: boolean): string | null {
  const lines: string[] = raw.replace(/\r\n?/g, "\n").split("\n").map((line) => line.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim());
  const text: string = multiline ? lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() : lines.join(" ").trim();
  if (text.length === 0 || [...text].length > max) return null;
  return text;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isNum = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isStatus = (value: unknown): value is TicketStatus => value === "open" || value === "in_progress" || value === "closed";

/** Lê o contexto do banco (campo estranho = vazio). */
function readContext(raw: unknown): TicketContext {
  const data: Record<string, unknown> = isRecord(raw) ? raw : {};
  const text = (key: string): string => (typeof data[key] === "string" ? String(data[key]) : "");
  const num = (key: string): number => (isNum(data[key]) ? Number(data[key]) : 0);
  return { device: text("device"), platform: text("platform"), pack: num("pack"), zone: text("zone"), x: num("x"), z: num("z") };
}

/** Lê um ticket do banco (não confiável); `null` se inválido. */
export function readTicket(raw: unknown): Ticket | null {
  if (!isRecord(raw)) return null;
  const { id, playerId, playerName, kind, title, text, context, status, createdAt, progressAt, closedAt, reply, staffName, seen } = raw;
  if (typeof id !== "string" || typeof playerId !== "string" || typeof playerName !== "string") return null;
  if (!isTicketKind(kind) || typeof title !== "string" || typeof text !== "string" || !isStatus(status) || !isNum(createdAt)) return null;
  return {
    id, playerId, playerName, kind, title, text, status, createdAt,
    context: readContext(context),
    progressAt: isNum(progressAt) ? progressAt : null,
    closedAt: isNum(closedAt) ? closedAt : null,
    reply: typeof reply === "string" ? reply : null,
    staffName: typeof staffName === "string" ? staffName : null,
    seen: seen === true,
  };
}

/** `true` se o ticket ainda aparece nas listas em [nowMs] (não fechado, ou fechado há menos de 7 dias). */
export function isTicketVisible(ticket: Ticket, nowMs: number): boolean {
  return ticket.closedAt === null || nowMs - ticket.closedAt < CLOSED_VISIBLE_MS;
}

/** Onde os tickets gravam (o `GameServer` liga no banco). */
export interface TicketsHost {
  save(ticket: Ticket): void;
}

/** Motivo de recusa. */
export type TicketFailure = "too_many_tickets" | "ticket_gone";

/** Os tickets que ainda aparecem nas listas (abertos, em andamento e fechados há menos de 7 dias). */
export class Tickets {
  private readonly tickets: Map<string, Ticket> = new Map();
  private nextId: number = 1;

  constructor(private readonly host: TicketsHost) {}

  /**
   * O jogador [playerId] trocou de nome ([JOGO-38]): troca o `playerName` dos tickets dele que estão na memória
   * (grava cada um). `staffName` não guarda id e fica com o nome da época.
   */
  renamePlayer(playerId: string, name: string): void {
    for (const ticket of this.tickets.values()) {
      if (ticket.playerId !== playerId || ticket.playerName === name) continue;
      const renamed: Ticket = { ...ticket, playerName: name };
      this.tickets.set(renamed.id, renamed);
      this.host.save(renamed);
    }
  }

  /** Carrega do banco ao ligar o servidor (o store já filtra os fechados velhos; aqui confere de novo). */
  load(tickets: readonly Ticket[], nowMs: number): void {
    for (const ticket of tickets) if (isTicketVisible(ticket, nowMs)) this.tickets.set(ticket.id, ticket);
  }

  /** O ticket [id], ou `undefined`. */
  get(id: string): Ticket | undefined {
    return this.tickets.get(id);
  }

  /** Quantos tickets de [playerId] ocupam vaga (abertos + em andamento). */
  openCount(playerId: string): number {
    let count: number = 0;
    for (const ticket of this.tickets.values()) if (ticket.playerId === playerId && ticket.status !== "closed") count++;
    return count;
  }

  /** Abre um ticket (textos já limpos). Recusa com `too_many_tickets` se já tem {@link MAX_OPEN_TICKETS} ocupando vaga. */
  create(playerId: string, playerName: string, kind: TicketKind, title: string, text: string, context: TicketContext, nowMs: number): Ticket | TicketFailure {
    if (this.openCount(playerId) >= MAX_OPEN_TICKETS) return "too_many_tickets";
    const ticket: Ticket = {
      id: `${nowMs.toString(36)}-${(this.nextId++).toString(36)}-${playerId}`,
      playerId, playerName, kind, title, text, context,
      status: "open", createdAt: nowMs, progressAt: null, closedAt: null, reply: null, staffName: null, seen: false,
    };
    this.tickets.set(ticket.id, ticket);
    this.host.save(ticket);
    return ticket;
  }

  /** Tickets de [playerId] que ainda aparecem, mais novos primeiro. */
  mine(playerId: string, nowMs: number): Ticket[] {
    return [...this.tickets.values()].filter((t) => t.playerId === playerId && isTicketVisible(t, nowMs)).sort((a, b) => b.createdAt - a.createdAt);
  }

  /**
   * Todos os que ainda aparecem, para a equipe: primeiro os abertos (mais velhos antes: esperam há mais tempo),
   * depois os em andamento, depois os fechados (mais recentes antes).
   */
  all(nowMs: number): Ticket[] {
    const order: Record<TicketStatus, number> = { open: 0, in_progress: 1, closed: 2 };
    return [...this.tickets.values()]
      .filter((t) => isTicketVisible(t, nowMs))
      .sort((a, b) => order[a.status] - order[b.status] || (a.status === "closed" ? (b.closedAt ?? 0) - (a.closedAt ?? 0) : a.createdAt - b.createdAt));
  }

  /** Marca [id] "Em andamento" (só se está aberto; em andamento de novo não muda nada). */
  markInProgress(id: string, nowMs: number): Ticket | TicketFailure {
    const ticket: Ticket | undefined = this.tickets.get(id);
    if (ticket === undefined || ticket.status === "closed") return "ticket_gone";
    if (ticket.status === "in_progress") return ticket;
    const changed: Ticket = { ...ticket, status: "in_progress", progressAt: nowMs };
    this.tickets.set(id, changed);
    this.host.save(changed);
    return changed;
  }

  /** Fecha [id] com a resposta final [reply] (já limpa) de [staffName]. Fechado não reabre. */
  close(id: string, reply: string, staffName: string, nowMs: number): Ticket | TicketFailure {
    const ticket: Ticket | undefined = this.tickets.get(id);
    if (ticket === undefined || ticket.status === "closed") return "ticket_gone";
    const closed: Ticket = { ...ticket, status: "closed", closedAt: nowMs, reply, staffName, seen: false };
    this.tickets.set(id, closed);
    this.host.save(closed);
    return closed;
  }

  /** Respostas de [playerId] que ele ainda não viu; marca como vistas. */
  takeUnseen(playerId: string): Ticket[] {
    const unseen: Ticket[] = [];
    for (const ticket of this.tickets.values()) {
      if (ticket.playerId !== playerId || ticket.status !== "closed" || ticket.seen) continue;
      const done: Ticket = { ...ticket, seen: true };
      this.tickets.set(ticket.id, done);
      this.host.save(done);
      unseen.push(done);
    }
    return unseen;
  }

  /** Tira da memória os fechados há mais de {@link CLOSED_VISIBLE_MS} (no banco continuam). */
  prune(nowMs: number): void {
    for (const ticket of [...this.tickets.values()]) if (!isTicketVisible(ticket, nowMs)) this.tickets.delete(ticket.id);
  }
}
