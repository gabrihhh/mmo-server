import { MongoClient, MongoServerError, type Collection, type Db } from "mongodb";

import { normalizeKey } from "./credentials.js";
import { readInventory, starterInventory, type Inventory, type ItemStack } from "../items/inventory.js";
import { STARTING_PROGRESS, readProgress, type Progress } from "../progression/level.js";
import { STARTING_STATS, readStats, type PlayerStats } from "../progression/stats.js";
import { EMPTY_PERIODS, readPeriods, type PeriodCounters, type RankingSource } from "../progression/ranking.js";
import { DEFAULT_SOCIAL_SETTINGS, isBodyType, readSocialSettings, type BodyType, type SocialSettings } from "../net/protocol.js";
import { readFriendIds } from "../social/friends.js";
import { readCastleRecord, type CastleRecord } from "../castles/castles.js";
import { isBetterRun, readHordeRun, type HordeRun } from "../horde/runs.js";
import { readGuildRecord, type GuildRecord } from "../social/guilds.js";
import { readListing, type Listing } from "../items/market.js";
import { readPremium, type PremiumState } from "../premium/premium.js";
import { TUTORIAL_START, readTutorialStep, type TutorialStepId } from "../progression/tutorial.js";
import { readColosseumRecord, type ColosseumRecord } from "../arena/record.js";
import { CLOSED_VISIBLE_MS, readTicket, type Ticket } from "../social/tickets.js";
import { hashPassword, verifyPassword } from "./password.js";
import { RENAME_COOLDOWN_MS, nextNameKeys, readNameHistory, readNameKeys, type NameHistoryEntry, type NameKey } from "./names.js";
import {
  MAX_SESSIONS_PER_ACCOUNT,
  generatePlayerId,
  generateSessionToken,
  hashSessionToken,
  isGuestEmail,
  type Account,
  type AccountStore,
  type AuthSuccess,
  type ColosseumTarget,
  type HordeTarget,
  type PasswordResetRecord,
  type RegisterResult,
  type RenameRequest,
  type RenameResult,
  type ResetTarget,
  type SavedPosition,
} from "./AccountStore.js";

/** Endereço padrão do MongoDB local (docker-compose.yml). Trocar com a variável MONGO_URL. */
export const DEFAULT_MONGO_URL = "mongodb://localhost:27017/mmo";

/** Documento da coleção `accounts`. Ver mmo-docs [INFRA-07]. */
interface AccountDocument {
  /** Id interno do jogador (único). */
  playerId: string;
  /** Username como foi digitado (é o que aparece no jogo). */
  username: string;
  /** Username normalizado (minúsculas): índice único, usado no login. */
  usernameKey: string;
  /** E-mail normalizado (minúsculas): índice único, usado no login. */
  emailKey: string;
  /** Hash scrypt da senha (ver password.ts). A senha em si nunca é salva. */
  passwordHash: string;
  /** SHA-256 dos tokens de sessão ativos (um por aparelho, no máximo MAX_SESSIONS_PER_ACCOUNT). */
  sessionHashes: string[];
  createdAt: Date;
  lastLoginAt: Date;
  lastPosition: SavedPosition | null;
  /** Vestido + mochila. Pode faltar em conta antiga (vira o inicial ao ler). Lido sempre por readInventory. */
  inventory?: Inventory;
  /** Corpo do personagem ("male" | "female"). Falta/null = ainda não escolheu (conta antiga também). */
  body?: string | null;
  /** Nível e XP ([JOGO-12]). Pode faltar em conta antiga (vira nível 1 ao ler). Lido sempre por readProgress. */
  progress?: Progress;
  /** Contadores do perfil ([SOC-08]). Pode faltar em conta antiga (= tudo zero). Lido sempre por readStats. */
  stats?: PlayerStats;
  /** Contadores do dia/semana dos rankings ([SOC-07]). Pode faltar (= vazio). Lido sempre por readPeriods. */
  periods?: PeriodCounters;
  /** Amigos (ids de jogador, mútuo, [SOC-04]). Pode faltar em conta antiga (= nenhum). Lido sempre por readFriendIds. */
  friends?: string[];
  /** Configuração social ([SOC-04]). Pode faltar em conta antiga (= mostra tudo). Lido sempre por readSocialSettings. */
  social?: SocialSettings;
  /** Quando saiu por vontade própria da última guilda (ms, [SOC-06]); falta/null = nunca. */
  guildLeftAt?: number | null;
  /** Loja premium ([JOGO-27]): Diamantes, VIP, histórico. Pode faltar (= nada). Lido sempre por readPremium. */
  premium?: PremiumState;
  /** Coliseu ([JOGO-28]): ranking por modo, Pontos, bloqueio, teto diário. Pode faltar (= nada). Lido por readColosseumRecord. */
  colosseum?: ColosseumRecord;
  /** Passo do tutorial ([JOGO-40]). Conta nova grava {@link TUTORIAL_START}; FALTA = conta antiga, já concluiu. Lido por readTutorialStep. */
  tutorial?: number;
  /** Código de recuperar senha pendente ([INFRA-13]); falta/null = nenhum. */
  passwordReset?: PasswordResetRecord | null;
  /**
   * Moderador dos tickets ([SOC-10]). Não tem tela: liga-se direto no banco
   * (`db.accounts.updateOne({ usernameKey: "nome" }, { $set: { moderator: true } })`); vale no próximo login.
   * Falta = não é.
   */
  moderator?: boolean;
  /**
   * Admin ([SOC-10]), preso ao `playerId` (trocar o nome não muda). Liga-se direto no banco
   * (`db.accounts.updateOne({ playerId: "…" }, { $set: { admin: true } })`); vale no próximo login. Falta = não é.
   * > mudança (2026-12-09): antes era o username `patara` fixo no código (a migração em `connect` marca essa conta).
   */
  admin?: boolean;
  /**
   * Nome atual e nomes antigos reservados ([JOGO-38]): índice único multikey em `nameKeys.key`, então duas contas
   * nunca seguram o mesmo nome (a mesma conta pode, ao voltar ao antigo). Conta antiga sem o campo é preenchida pela
   * migração em `connect`. Reserva vencida continua no índice até alguém colidir com ela (aí é tirada e tenta de novo).
   */
  nameKeys?: NameKey[];
  /** Quando (ms) trocou de nome pela última vez; falta/null = nunca. */
  renamedAt?: number | null;
  /** Nomes que a conta já usou (só a equipe vê). Falta = nenhum. */
  nameHistory?: NameHistoryEntry[];
}

/** Objeto comum (não nulo, não lista). */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Lê o código de recuperar senha do banco (formato estranho = nenhum). */
function readResetRecord(raw: unknown): PasswordResetRecord | null {
  if (!isPlainRecord(raw)) return null;
  const { codeHash, expiresAt, attempts, sentAt } = raw;
  if (typeof codeHash !== "string" || typeof expiresAt !== "number" || typeof attempts !== "number" || typeof sentAt !== "number") return null;
  return { codeHash, expiresAt, attempts, sentAt };
}

/** Código de erro do MongoDB para violação de índice único. */
const DUPLICATE_KEY = 11000;

/** Contas guardadas no MongoDB (coleção `accounts`). */
export class MongoAccountStore implements AccountStore {
  private constructor(
    private readonly client: MongoClient,
    private readonly db: Db,
    private readonly accounts: Collection<AccountDocument>,
    private readonly guilds: Collection<GuildRecord>,
    private readonly castles: Collection<CastleRecord>,
    private readonly market: Collection<Listing>,
    private readonly tickets: Collection<Ticket>,
    private readonly hordeRuns: Collection<HordeRun>,
  ) {}

  /**
   * Conecta, cria os índices (se faltarem) e devolve o store pronto.
   * Falha rápido (5 s) se o banco não estiver no ar.
   */
  static async connect(url: string = DEFAULT_MONGO_URL): Promise<MongoAccountStore> {
    const client: MongoClient = new MongoClient(url, { serverSelectionTimeoutMS: 5000 });
    await client.connect();
    const db: Db = client.db();
    const accounts: Collection<AccountDocument> = db.collection<AccountDocument>("accounts");
    await accounts.createIndex({ playerId: 1 }, { unique: true });
    await accounts.createIndex({ usernameKey: 1 }, { unique: true });
    await accounts.createIndex({ emailKey: 1 }, { unique: true });
    await accounts.createIndex({ sessionHashes: 1 });
    // Nomes reservados ([JOGO-38]): preenche nameKeys das contas antigas ANTES do índice único (senão ele não sobe).
    await accounts.updateMany({ nameKeys: { $exists: false } }, [{ $set: { nameKeys: [{ key: "$usernameKey", username: "$username", until: null }] } }]);
    // Parcial: só conta com chave de nome entra no índice (sem isso, contas sem o campo colidiriam como `null`).
    await accounts.createIndex({ "nameKeys.key": 1 }, { unique: true, partialFilterExpression: { "nameKeys.key": { $type: "string" } } });
    // Admin por flag (2026-12-09): o admin era o username `patara` no código; sem nenhum admin ainda, marca essa conta.
    if ((await accounts.countDocuments({ admin: true })) === 0) await accounts.updateOne({ usernameKey: "patara" }, { $set: { admin: true } });
    // Guildas ([SOC-06]): ficam todas na memória do servidor; o índice só garante id único.
    const guilds: Collection<GuildRecord> = db.collection<GuildRecord>("guilds");
    await guilds.createIndex({ id: 1 }, { unique: true });
    // Castelos das guildas ([JOGO-29]): um documento por mapa, todos na memória do servidor.
    const castles: Collection<CastleRecord> = db.collection<CastleRecord>("castles");
    await castles.createIndex({ mapId: 1 }, { unique: true });
    // Mercado ([JOGO-25]): idem, todos na memória do servidor.
    const market: Collection<Listing> = db.collection<Listing>("market");
    await market.createIndex({ id: 1 }, { unique: true });
    // Tickets ([SOC-10]): só os que aparecem vão para a memória; os fechados velhos ficam aqui para sempre.
    const tickets: Collection<Ticket> = db.collection<Ticket>("tickets");
    await tickets.createIndex({ id: 1 }, { unique: true });
    await tickets.createIndex({ status: 1, closedAt: 1 });
    // Corridas da Horda ([JOGO-42]): uma por grupo e dia (a melhor).
    const hordeRuns: Collection<HordeRun> = db.collection<HordeRun>("horde_runs");
    await hordeRuns.createIndex({ groupKey: 1, dayKey: 1 }, { unique: true });
    return new MongoAccountStore(client, db, accounts, guilds, castles, market, tickets, hordeRuns);
  }

  async register(username: string, email: string, password: string): Promise<RegisterResult> {
    const usernameKey: string = normalizeKey(username);
    const emailKey: string = normalizeKey(email);
    // Checagem amigável antes do hash (caro); o índice único garante mesmo em cadastros simultâneos.
    if (await this.nameTaken(usernameKey, Date.now(), null)) return { ok: false, reason: "username_taken" };
    if ((await this.accounts.countDocuments({ emailKey }, { limit: 1 })) > 0) return { ok: false, reason: "email_taken" };

    const sessionToken: string = generateSessionToken();
    const now: Date = new Date();
    const passwordHash: string = await hashPassword(password);
    for (let attempt = 0; attempt < 5; attempt++) {
      const doc: AccountDocument = {
        playerId: generatePlayerId(),
        username: username.trim(),
        usernameKey,
        emailKey,
        passwordHash,
        sessionHashes: [hashSessionToken(sessionToken)],
        createdAt: now,
        lastLoginAt: now,
        lastPosition: null,
        inventory: starterInventory(),
        body: null,
        progress: STARTING_PROGRESS,
        stats: STARTING_STATS,
        periods: EMPTY_PERIODS,
        friends: [],
        social: DEFAULT_SOCIAL_SETTINGS,
        tutorial: TUTORIAL_START,
        nameKeys: [{ key: usernameKey, username: username.trim(), until: null }],
      };
      try {
        await this.accounts.insertOne(doc);
        return { ok: true, account: MongoAccountStore.toAccount(doc), sessionToken };
      } catch (error: unknown) {
        if (!(error instanceof MongoServerError && error.code === DUPLICATE_KEY)) throw error;
        const key: unknown = error.keyPattern;
        if (typeof key === "object" && key !== null && "usernameKey" in key) return { ok: false, reason: "username_taken" };
        // Nome reservado por outra conta: se a reserva venceu, nameTaken a libera e tenta de novo; senão, em uso.
        if (typeof key === "object" && key !== null && "nameKeys.key" in key) {
          if (await this.nameTaken(usernameKey, Date.now(), null)) return { ok: false, reason: "username_taken" };
          continue;
        }
        if (typeof key === "object" && key !== null && "emailKey" in key) return { ok: false, reason: "email_taken" };
        // Colisão de playerId (raríssima): tenta de novo com outro.
      }
    }
    throw new Error("não foi possível gerar um playerId único");
  }

  async login(usernameOrEmail: string, password: string): Promise<AuthSuccess | null> {
    const key: string = normalizeKey(usernameOrEmail);
    const doc: AccountDocument | null = await this.accounts.findOne({ $or: [{ usernameKey: key }, { emailKey: key }] });
    if (doc === null || !(await verifyPassword(password, doc.passwordHash))) return null;

    const sessionToken: string = generateSessionToken();
    await this.accounts.updateOne(
      { playerId: doc.playerId },
      {
        $set: { lastLoginAt: new Date() },
        // Adiciona a sessão nova e mantém só as N mais recentes.
        $push: { sessionHashes: { $each: [hashSessionToken(sessionToken)], $slice: -MAX_SESSIONS_PER_ACCOUNT } },
      },
    );
    return { ok: true, account: MongoAccountStore.toAccount(doc), sessionToken };
  }

  async resume(sessionToken: string): Promise<Account | null> {
    const doc: AccountDocument | null = await this.accounts.findOneAndUpdate(
      { sessionHashes: hashSessionToken(sessionToken) },
      { $set: { lastLoginAt: new Date() } },
      { returnDocument: "after" },
    );
    return doc === null ? null : MongoAccountStore.toAccount(doc);
  }

  async logout(sessionToken: string): Promise<void> {
    const hash: string = hashSessionToken(sessionToken);
    await this.accounts.updateOne({ sessionHashes: hash }, { $pull: { sessionHashes: hash } });
  }

  async savePosition(playerId: string, position: SavedPosition): Promise<void> {
    await this.accounts.updateOne({ playerId }, { $set: { lastPosition: position } });
  }

  async saveInventory(playerId: string, inventory: Inventory): Promise<void> {
    await this.accounts.updateOne({ playerId }, { $set: { inventory } });
  }

  async saveProgress(playerId: string, progress: Progress): Promise<void> {
    await this.accounts.updateOne({ playerId }, { $set: { progress } });
  }

  async saveStats(playerId: string, stats: PlayerStats, periods: PeriodCounters): Promise<void> {
    await this.accounts.updateOne({ playerId }, { $set: { stats, periods } });
  }

  async rankingSources(): Promise<RankingSource[]> {
    const result: RankingSource[] = [];
    const docs = this.accounts.find(
      {
        $or: [{ "stats.monsterXp": { $gt: 0 } }, { "stats.kills": { $gt: 0 } }, { colosseum: { $exists: true } }],
        emailKey: { $not: /@convidado\.local$/ },
      },
      { projection: { playerId: 1, username: 1, stats: 1, periods: 1, colosseum: 1 } },
    );
    for await (const doc of docs) {
      result.push({ id: doc.playerId, name: doc.username, stats: readStats(doc.stats), periods: readPeriods(doc.periods), colosseum: readColosseumRecord(doc.colosseum) });
    }
    return result;
  }

  async chooseBody(playerId: string, body: BodyType, hand: ItemStack | null): Promise<boolean> {
    // Só grava se ainda não houver corpo: a escolha é para sempre (e duas conexões não brigam). A arma inicial vai na
    // mesma escrita: ou grava as duas, ou nenhuma (não dá para ganhar duas armas escolhendo duas vezes).
    const result = await this.accounts.updateOne(
      { playerId, $or: [{ body: null }, { body: { $exists: false } }] },
      { $set: hand === null ? { body } : { body, "inventory.equipped.hand": hand } },
    );
    return result.modifiedCount === 1;
  }

  async addFriendship(a: string, b: string): Promise<void> {
    // $addToSet: repetir não duplica (dois aceites quase juntos, por exemplo).
    await this.accounts.updateOne({ playerId: a }, { $addToSet: { friends: b } });
    await this.accounts.updateOne({ playerId: b }, { $addToSet: { friends: a } });
  }

  async removeFriendship(a: string, b: string): Promise<void> {
    await this.accounts.updateOne({ playerId: a }, { $pull: { friends: b } });
    await this.accounts.updateOne({ playerId: b }, { $pull: { friends: a } });
  }

  async usernamesOf(playerIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const names: Map<string, string> = new Map();
    if (playerIds.length === 0) return names;
    const docs = this.accounts.find({ playerId: { $in: [...playerIds] } }, { projection: { playerId: 1, username: 1 } });
    for await (const doc of docs) names.set(doc.playerId, doc.username);
    return names;
  }

  async saveSocialSettings(playerId: string, settings: SocialSettings): Promise<void> {
    await this.accounts.updateOne({ playerId }, { $set: { social: settings } });
  }

  async saveGuildLeftAt(playerId: string, atMs: number): Promise<void> {
    await this.accounts.updateOne({ playerId }, { $set: { guildLeftAt: atMs } });
  }

  async savePremium(playerId: string, premium: PremiumState): Promise<void> {
    await this.accounts.updateOne({ playerId }, { $set: { premium } });
  }

  async savePurchase(playerId: string, premium: PremiumState, inventory: Inventory): Promise<void> {
    await this.accounts.updateOne({ playerId }, { $set: { premium, inventory } });
  }

  /**
   * Quem segura a chave de nome [key] em [nowMs], fora [except]: `null` = livre. Reserva vencida de outra conta é
   * tirada aqui (`$pull`), liberando o índice único.
   */
  private async nameHolder(key: string, nowMs: number, except: string | null): Promise<"taken" | "reserved" | null> {
    const filter = except === null ? { "nameKeys.key": key } : { "nameKeys.key": key, playerId: { $ne: except } };
    const doc = await this.accounts.findOne(filter, { projection: { playerId: 1, usernameKey: 1, nameKeys: 1 } });
    if (doc === null) {
      const legacy = await this.accounts.findOne(except === null ? { usernameKey: key } : { usernameKey: key, playerId: { $ne: except } }, { projection: { playerId: 1 } });
      return legacy === null ? null : "taken";
    }
    if (doc.usernameKey === key) return "taken";
    const entry: NameKey | undefined = (doc.nameKeys ?? []).find((candidate) => candidate.key === key);
    if (entry === undefined || entry.until === null) return "taken";
    if (entry.until > nowMs) return "reserved";
    await this.accounts.updateOne({ playerId: doc.playerId }, { $pull: { nameKeys: { key, until: { $lte: nowMs } } } });
    return null;
  }

  /** `true` se a chave [key] está em uso ou reservada por outra conta (libera reserva vencida). */
  private async nameTaken(key: string, nowMs: number, except: string | null): Promise<boolean> {
    return (await this.nameHolder(key, nowMs, except)) !== null;
  }

  async renameAccount(playerId: string, request: RenameRequest): Promise<RenameResult> {
    const doc: AccountDocument | null = await this.accounts.findOne({ playerId });
    if (doc === null) return { ok: false, reason: "username_taken" };
    const key: string = normalizeKey(request.username);
    const newName: string = request.username.trim();
    for (let attempt = 0; attempt < 2; attempt++) {
      const holder = await this.nameHolder(key, request.nowMs, playerId);
      if (holder !== null) return { ok: false, reason: holder === "reserved" ? "username_reserved" : "username_taken" };
      const nameKeys: NameKey[] = nextNameKeys(readNameKeys(doc.nameKeys, doc.username), doc.username, newName, request.nowMs);
      const history: NameHistoryEntry = { username: doc.username, until: request.nowMs };
      const cooldown = request.ignoreCooldown
        ? {}
        : { $or: [{ renamedAt: null }, { renamedAt: { $exists: false } }, { renamedAt: { $lte: request.nowMs - RENAME_COOLDOWN_MS } }] };
      try {
        // Uma escrita só: saldo e espera no filtro; nome, chaves, histórico e Loja juntos ([JOGO-38]).
        const result = await this.accounts.updateOne(
          { playerId, "premium.diamonds": { $gte: request.price }, ...cooldown },
          {
            $set: { username: newName, usernameKey: key, nameKeys, renamedAt: request.nowMs, premium: request.premium },
            $push: { nameHistory: history },
          },
        );
        if (result.matchedCount === 0) {
          const fresh = await this.accounts.findOne({ playerId }, { projection: { premium: 1 } });
          return { ok: false, reason: readPremium(fresh?.premium).diamonds < request.price ? "not_enough_diamonds" : "rename_cooldown" };
        }
        return { ok: true, username: newName, renamedAt: request.nowMs, nameKeys, nameHistory: [...readNameHistory(doc.nameHistory), history] };
      } catch (error: unknown) {
        // Outra conta pegou o nome entre a conferência e a escrita: confere de novo (libera reserva vencida) e tenta 1x.
        if (!(error instanceof MongoServerError && error.code === DUPLICATE_KEY)) throw error;
      }
    }
    return { ok: false, reason: "username_taken" };
  }

  async nameHistoriesOf(playerIds: readonly string[]): Promise<ReadonlyMap<string, readonly string[]>> {
    const result: Map<string, readonly string[]> = new Map();
    if (playerIds.length === 0) return result;
    const docs = this.accounts.find({ playerId: { $in: [...playerIds] }, "nameHistory.0": { $exists: true } }, { projection: { playerId: 1, nameHistory: 1 } });
    for await (const doc of docs) result.set(doc.playerId, readNameHistory(doc.nameHistory).map((entry) => entry.username));
    return result;
  }

  async saveTutorial(playerId: string, step: TutorialStepId): Promise<void> {
    await this.accounts.updateOne({ playerId }, { $set: { tutorial: step } });
  }

  async saveColosseum(playerId: string, colosseum: ColosseumRecord): Promise<void> {
    await this.accounts.updateOne({ playerId }, { $set: { colosseum } });
  }

  async loadColosseumTarget(playerId: string): Promise<ColosseumTarget | null> {
    const doc = await this.accounts.findOne({ playerId }, { projection: { progress: 1, colosseum: 1, premium: 1 } });
    return doc === null ? null : { progress: readProgress(doc.progress), colosseum: readColosseumRecord(doc.colosseum), premium: readPremium(doc.premium) };
  }

  async loadHordeTarget(playerId: string): Promise<HordeTarget | null> {
    const doc = await this.accounts.findOne({ playerId }, { projection: { progress: 1, inventory: 1, premium: 1 } });
    return doc === null ? null : { progress: readProgress(doc.progress), inventory: readInventory(doc.inventory), premium: readPremium(doc.premium) };
  }

  async saveHordeRun(run: HordeRun): Promise<void> {
    const current: HordeRun | null = readHordeRun(await this.hordeRuns.findOne({ groupKey: run.groupKey, dayKey: run.dayKey }, { projection: { _id: 0 } }));
    if (current !== null && !isBetterRun(run, current)) return;
    await this.hordeRuns.replaceOne({ groupKey: run.groupKey, dayKey: run.dayKey }, { ...run, names: [...run.names] }, { upsert: true });
  }

  async loadHordeRuns(): Promise<HordeRun[]> {
    const result: HordeRun[] = [];
    for await (const doc of this.hordeRuns.find({}, { projection: { _id: 0 } })) {
      const run: HordeRun | null = readHordeRun(doc);
      if (run !== null) result.push(run);
    }
    return result;
  }

  async loadGuilds(): Promise<GuildRecord[]> {
    const result: GuildRecord[] = [];
    for await (const doc of this.guilds.find({}, { projection: { _id: 0 } })) {
      const guild: GuildRecord | null = readGuildRecord(doc);
      if (guild !== null) result.push(guild);
    }
    return result;
  }

  async saveGuild(guild: GuildRecord): Promise<void> {
    await this.guilds.replaceOne({ id: guild.id }, { ...guild, members: [...guild.members] }, { upsert: true });
  }

  async loadCastles(): Promise<CastleRecord[]> {
    const result: CastleRecord[] = [];
    for await (const doc of this.castles.find({}, { projection: { _id: 0 } })) {
      const castle: CastleRecord | null = readCastleRecord(doc);
      if (castle !== null) result.push(castle);
    }
    return result;
  }

  async saveCastle(castle: CastleRecord): Promise<void> {
    await this.castles.replaceOne({ mapId: castle.mapId }, { ...castle, bags: [...castle.bags], inTransit: [...castle.inTransit] }, { upsert: true });
  }

  async loadListings(): Promise<Listing[]> {
    const result: Listing[] = [];
    for await (const doc of this.market.find({}, { projection: { _id: 0 } })) {
      const listing: Listing | null = readListing(doc);
      if (listing !== null) result.push(listing);
    }
    return result;
  }

  async saveListing(listing: Listing): Promise<void> {
    await this.market.replaceOne({ id: listing.id }, { ...listing }, { upsert: true });
  }

  async deleteListing(listingId: string): Promise<void> {
    await this.market.deleteOne({ id: listingId });
  }

  async loadTickets(nowMs: number): Promise<Ticket[]> {
    const result: Ticket[] = [];
    const filter = { $or: [{ status: { $ne: "closed" as const } }, { closedAt: { $gt: nowMs - CLOSED_VISIBLE_MS } }] };
    for await (const doc of this.tickets.find(filter, { projection: { _id: 0 } })) {
      const ticket: Ticket | null = readTicket(doc);
      if (ticket !== null) result.push(ticket);
    }
    return result;
  }

  async saveTicket(ticket: Ticket): Promise<void> {
    await this.tickets.replaceOne({ id: ticket.id }, { ...ticket }, { upsert: true });
  }

  async addGold(playerId: string, amount: number): Promise<void> {
    await this.accounts.updateOne({ playerId }, { $inc: { "progress.gold": amount } });
  }

  async deleteGuild(guildId: string): Promise<void> {
    await this.guilds.deleteOne({ id: guildId });
  }

  async findForReset(usernameOrEmail: string): Promise<ResetTarget | null> {
    const key: string = normalizeKey(usernameOrEmail);
    const doc: AccountDocument | null = await this.accounts.findOne({ $or: [{ usernameKey: key }, { emailKey: key }] });
    if (doc === null) return null;
    return { playerId: doc.playerId, username: doc.username, email: doc.emailKey, reset: readResetRecord(doc.passwordReset) };
  }

  async saveReset(playerId: string, reset: PasswordResetRecord | null): Promise<void> {
    await this.accounts.updateOne({ playerId }, { $set: { passwordReset: reset } });
  }

  async setPassword(playerId: string, password: string): Promise<void> {
    const passwordHash: string = await hashPassword(password);
    // Senha nova: todos os aparelhos logados saem (quem roubou a sessão também).
    await this.accounts.updateOne({ playerId }, { $set: { passwordHash, sessionHashes: [], passwordReset: null } });
  }

  async isHealthy(): Promise<boolean> {
    try {
      await this.db.command({ ping: 1 });
      return true;
    } catch {
      return false;
    }
  }

  /** Fecha a conexão com o banco. */
  close(): Promise<void> {
    return this.client.close();
  }

  private static toAccount(doc: AccountDocument): Account {
    return {
      playerId: doc.playerId,
      username: doc.username,
      lastPosition: doc.lastPosition,
      inventory: readInventory(doc.inventory),
      body: isBodyType(doc.body) ? doc.body : null,
      progress: readProgress(doc.progress),
      stats: readStats(doc.stats),
      periods: readPeriods(doc.periods),
      friends: readFriendIds(doc.friends),
      social: readSocialSettings(doc.social),
      guildLeftAt: typeof doc.guildLeftAt === "number" ? doc.guildLeftAt : null,
      premium: readPremium(doc.premium),
      colosseum: readColosseumRecord(doc.colosseum),
      tutorial: readTutorialStep(doc.tutorial),
      guest: isGuestEmail(doc.emailKey),
      moderator: doc.moderator === true,
      admin: doc.admin === true,
      renamedAt: typeof doc.renamedAt === "number" ? doc.renamedAt : null,
      nameKeys: readNameKeys(doc.nameKeys, doc.username),
      nameHistory: readNameHistory(doc.nameHistory),
    };
  }
}
