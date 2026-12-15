/**
 * Estado persistente dos castelos das guildas ([JOGO-29], plano `mmo-docs/plans/plan-5/`): dono, cofre (gold da taxa)
 * e bolsas no baú de cada mapa. Módulo PURO (sem rede nem `Zone`), no molde de `social/guilds.ts`: tudo na memória,
 * carregado ao ligar o servidor ({@link Castles.load}) e gravado no banco pela `host.save` (coleção `castles`).
 *
 * Regras (spec aprovada em 2026-12-14):
 * - **taxa**: com dono, cada monstro morto no mapa soma {@link CASTLE_TAX} do gold dele ao cofre (o jogador recebe o
 *   gold inteiro; é gold novo do jogo). Sem dono não acumula;
 * - **relógio**: a cada {@link CASTLE_PAYOUT_HOURS} h fixas, contadas desde o início do servidor, o cofre > 0 vira UMA
 *   bolsa no baú (valor exato) e zera. Sem gold, nada. As bolsas acumulam;
 * - **troca de dono** mantém cofre e bolsas; **guilda apagada** deixa o castelo sem dono (cofre e bolsas guardados);
 * - **baú**: só membros da guilda dona, uma bolsa por vez por jogador, a mais antiga primeiro;
 * - **reinício do servidor** (decisão do dono, 2026-12-14): bolsa levada ou solta no chão (`inTransit`) é gravada no banco
 *   e, ao ligar, volta ao baú do castelo de origem com o valor exato ({@link Castles.load}).
 */

/** Fração do gold de cada monstro morto que o jogo paga ao castelo com dono (provisório: 20%). */
export const CASTLE_TAX = 0.2;
/** De quantas em quantas horas o cofre vira bolsa (relógio fixo desde o início do servidor). */
export const CASTLE_PAYOUT_HOURS = 3;
/** Milissegundos entre dois pagamentos ({@link CASTLE_PAYOUT_HOURS}). */
export const CASTLE_PAYOUT_MS: number = CASTLE_PAYOUT_HOURS * 3_600_000;
/** De quanto em quanto (ms) as mudanças pequenas e frequentes (taxa) vão para o banco. */
export const CASTLE_SAVE_EVERY_MS = 5_000;
/** Intervalo mínimo (ms) entre dois avisos de ataque ao mesmo castelo ([JOGO-29]; provisório: 3 min). */
export const CASTLE_ALERT_COOLDOWN_MS = 3 * 60_000;

/** Um castelo como fica guardado (coleção `castles`, um documento por mapa). */
export interface CastleRecord {
  /** Id do mapa/zona (`campina`, `bosque`...). */
  readonly mapId: string;
  /** Guilda dona; `null` = sem dono. */
  readonly ownerGuildId: string | null;
  /** Gold da taxa acumulado desde a última bolsa. */
  readonly treasury: number;
  /** Valor (gold) de cada bolsa no baú, da mais antiga para a mais nova. */
  readonly bags: readonly number[];
  /**
   * Bolsas que saíram do baú e ainda não foram entregues no lobby (carregadas ou soltas no chão), com o valor delas.
   * Voltam ao baú ao ligar o servidor.
   */
  readonly inTransit: readonly number[];
}

/** Quem grava ({@link Castles} não conhece o banco). */
export interface CastlesHost {
  /** Grava (cria ou substitui) o castelo. */
  save(record: CastleRecord): void;
  /** Um castelo mudou (cofre, bolsas ou dono), gravado ou não ainda: a zona do mapa mostra o cofre e o baú. Opcional. */
  changed?(record: CastleRecord): void;
}

/** Resultado de {@link Castles.takeBag}. */
export type TakeBagResult =
  | { readonly ok: true; readonly gold: number }
  | { readonly ok: false; readonly reason: "not_owner" | "busy" | "empty" };

/** Lê um castelo guardado no banco; formato estranho = `null`. */
export function readCastleRecord(raw: unknown): CastleRecord | null {
  if (typeof raw !== "object" || raw === null) return null;
  const mapId: unknown = Reflect.get(raw, "mapId");
  if (typeof mapId !== "string" || mapId === "") return null;
  const owner: unknown = Reflect.get(raw, "ownerGuildId");
  const treasury: unknown = Reflect.get(raw, "treasury");
  const amounts = (value: unknown): number[] =>
    Array.isArray(value) ? value.filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0) : [];
  return {
    mapId,
    ownerGuildId: typeof owner === "string" ? owner : null,
    treasury: typeof treasury === "number" && Number.isFinite(treasury) && treasury > 0 ? treasury : 0,
    bags: amounts(Reflect.get(raw, "bags")),
    inTransit: amounts(Reflect.get(raw, "inTransit")),
  };
}

/** Todos os castelos do servidor (um por mapa da grade). */
export class Castles {
  private readonly records: Map<string, CastleRecord> = new Map();
  /** Castelos com mudança ainda não gravada (a taxa grava em lote, {@link flush}). */
  private readonly dirty: Set<string> = new Set();
  /** Jogadores que estão com uma bolsa (uma por vez). */
  private readonly carriers: Set<string> = new Set();
  private nextPayoutMs: number = Number.POSITIVE_INFINITY;

  constructor(
    private readonly host: CastlesHost,
    private readonly payoutMs: number = CASTLE_PAYOUT_MS,
  ) {}

  /**
   * Carrega os castelos do banco e garante um registro por mapa de `mapIds`. Bolsas em trânsito (o servidor caiu com
   * elas na mão ou no chão) voltam ao baú com o valor exato e são gravadas.
   */
  load(records: readonly CastleRecord[], mapIds: readonly string[]): void {
    this.records.clear();
    for (const record of records) this.records.set(record.mapId, record);
    for (const mapId of mapIds) if (!this.records.has(mapId)) this.records.set(mapId, { mapId, ownerGuildId: null, treasury: 0, bags: [], inTransit: [] });
    for (const record of this.records.values()) {
      if (record.inTransit.length === 0) continue;
      this.update(record.mapId, { bags: [...record.bags, ...record.inTransit], inTransit: [] }, true);
    }
  }

  /** Liga o relógio: o primeiro pagamento é {@link CASTLE_PAYOUT_HOURS} h depois de `nowMs` (início do servidor). */
  start(nowMs: number): void {
    this.nextPayoutMs = nowMs + this.payoutMs;
  }

  /** Horário (ms, relógio de `Date.now()`) do próximo pagamento de bolsa; `Infinity` = relógio ainda não ligado ({@link start}). */
  nextPayoutAt(): number {
    return this.nextPayoutMs;
  }

  /** Castelo de `mapId` (`undefined` = mapa sem castelo). */
  get(mapId: string): CastleRecord | undefined {
    return this.records.get(mapId);
  }

  /** Guilda dona do castelo de `mapId` (`null` = sem dono). */
  owner(mapId: string): string | null {
    return this.records.get(mapId)?.ownerGuildId ?? null;
  }

  /** Gold acumulado no cofre de `mapId` desde a última bolsa. */
  treasury(mapId: string): number {
    return this.records.get(mapId)?.treasury ?? 0;
  }

  /** Valores das bolsas no baú de `mapId`, da mais antiga para a mais nova. */
  chestBags(mapId: string): readonly number[] {
    return this.records.get(mapId)?.bags ?? [];
  }

  /** Nova dona (`null` = ninguém). Cofre e bolsas ficam como estão ([spec] "Dono mudou"). Grava na hora. */
  setOwner(mapId: string, guildId: string | null): void {
    if (this.records.get(mapId) === undefined || this.owner(mapId) === guildId) return;
    this.update(mapId, { ownerGuildId: guildId }, true);
  }

  /**
   * Taxa de um monstro morto em `mapId` que pagou `gold` ao jogador: soma `round(gold × CASTLE_TAX)` ao cofre, só se há
   * dono. Devolve o que foi somado (0 = sem dono ou sem valor). Grava em lote.
   */
  addTax(mapId: string, gold: number): number {
    const record: CastleRecord | undefined = this.records.get(mapId);
    if (record === undefined || record.ownerGuildId === null) return 0;
    const tax: number = Math.round(gold * CASTLE_TAX);
    if (tax <= 0) return 0;
    this.update(mapId, { treasury: record.treasury + tax }, false);
    return tax;
  }

  /**
   * Relógio: a cada pagamento vencido, o cofre > 0 vira uma bolsa no baú e zera. Passar de vários horários de uma vez
   * (servidor parado) paga cada um, mas só o primeiro tem gold. Devolve os mapas que ganharam bolsa.
   */
  tick(nowMs: number): string[] {
    const paid: string[] = [];
    while (nowMs >= this.nextPayoutMs) {
      for (const record of [...this.records.values()]) {
        if (record.treasury <= 0) continue;
        this.update(record.mapId, { bags: [...record.bags, record.treasury], treasury: 0 }, true);
        paid.push(record.mapId);
      }
      this.nextPayoutMs += this.payoutMs;
    }
    return paid;
  }

  /**
   * Teste do admin ([JOGO-29], comando `/castelo ouro`): soma `gold` ao cofre de `mapId` sem exigir dono nem taxa. Devolve
   * o cofre novo, ou `null` se o mapa não tem castelo.
   */
  adminAddTreasury(mapId: string, gold: number): number | null {
    const record: CastleRecord | undefined = this.records.get(mapId);
    if (record === undefined || !Number.isFinite(gold) || gold <= 0) return null;
    this.update(mapId, { treasury: record.treasury + Math.floor(gold) }, true);
    return record.treasury + Math.floor(gold);
  }

  /**
   * Teste do admin (`/castelo bolsa`): vira o cofre de `mapId` numa bolsa no baú AGORA, sem mexer no relógio de 3 h.
   * Devolve o valor da bolsa, ou `null` se não há castelo ou o cofre está vazio.
   */
  adminPayoutNow(mapId: string): number | null {
    const record: CastleRecord | undefined = this.records.get(mapId);
    if (record === undefined || record.treasury <= 0) return null;
    this.update(mapId, { bags: [...record.bags, record.treasury], treasury: 0 }, true);
    return record.treasury;
  }

  /**
   * `playerId`, da guilda `guildId`, abre o baú de `mapId` e leva a bolsa mais antiga. Só a guilda dona; uma por vez por
   * jogador ({@link release} libera). A bolsa passa a "em trânsito" (gravada, volta ao baú se o servidor reiniciar).
   */
  takeBag(mapId: string, playerId: string, guildId: string | null): TakeBagResult {
    const record: CastleRecord | undefined = this.records.get(mapId);
    if (record === undefined || guildId === null || record.ownerGuildId !== guildId) return { ok: false, reason: "not_owner" };
    if (this.carriers.has(playerId)) return { ok: false, reason: "busy" };
    const [gold, ...rest] = record.bags;
    if (gold === undefined) return { ok: false, reason: "empty" };
    this.carriers.add(playerId);
    this.update(mapId, { bags: rest, inTransit: [...record.inTransit, gold] }, true);
    return { ok: true, gold };
  }

  /** `playerId` não está mais com bolsa (entregou ou largou no chão): pode abrir o baú de novo. */
  release(playerId: string): void {
    this.carriers.delete(playerId);
  }

  /** A bolsa de `gold` do castelo `mapId` foi entregue no lobby: sai do trânsito (o gold já foi para o jogador). */
  settle(mapId: string, gold: number): void {
    const record: CastleRecord | undefined = this.records.get(mapId);
    if (record === undefined) return;
    const index: number = record.inTransit.indexOf(gold);
    if (index < 0) return;
    this.update(mapId, { inTransit: record.inTransit.filter((_, i) => i !== index) }, true);
  }

  /** A bolsa de `gold` não chegou a lugar nenhum (mapa recusou, jogador sumiu): sai do trânsito e volta ao baú. */
  restore(mapId: string, gold: number): void {
    const record: CastleRecord | undefined = this.records.get(mapId);
    if (record === undefined) return;
    const index: number = record.inTransit.indexOf(gold);
    this.update(mapId, { bags: [...record.bags, gold], inTransit: index < 0 ? record.inTransit : record.inTransit.filter((_, i) => i !== index) }, true);
  }

  /** A guilda acabou: os castelos dela ficam sem dono (cofre e bolsas guardados). Devolve os mapas afetados. */
  onGuildRemoved(guildId: string): string[] {
    const mapIds: string[] = [];
    for (const record of this.records.values()) {
      if (record.ownerGuildId !== guildId) continue;
      mapIds.push(record.mapId);
      this.update(record.mapId, { ownerGuildId: null }, true);
    }
    return mapIds;
  }

  /** Grava o que ainda não foi gravado (a taxa, em lote). Chamado de tempos em tempos e ao fechar o servidor. */
  flush(): void {
    for (const mapId of this.dirty) {
      const record: CastleRecord | undefined = this.records.get(mapId);
      if (record !== undefined) this.host.save(record);
    }
    this.dirty.clear();
  }

  private update(mapId: string, change: Partial<CastleRecord>, immediate: boolean): void {
    const record: CastleRecord | undefined = this.records.get(mapId);
    if (record === undefined) return;
    const next: CastleRecord = { ...record, ...change };
    this.records.set(mapId, next);
    this.host.changed?.(next);
    this.dirty.add(mapId);
    if (immediate) this.flush();
  }
}
