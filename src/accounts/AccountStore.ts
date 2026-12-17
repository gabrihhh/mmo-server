import { createHash, randomBytes } from "node:crypto";

import { normalizeKey } from "./credentials.js";
import { readInventory, starterInventory, type Inventory, type ItemStack } from "../items/inventory.js";
import { STARTING_PROGRESS, readProgress, type Progress } from "../progression/level.js";
import { STARTING_STATS, readStats, type PlayerStats } from "../progression/stats.js";
import { EMPTY_PERIODS, readPeriods, type PeriodCounters, type RankingSource } from "../progression/ranking.js";
import { hashPassword, verifyPassword } from "./password.js";
import { DEFAULT_SOCIAL_SETTINGS, readSocialSettings, type BodyType, type SocialSettings } from "../net/protocol.js";
import { readFriendIds } from "../social/friends.js";
import { readCastleRecord, type CastleRecord } from "../castles/castles.js";
import { isBetterRun, readHordeRun, type HordeRun } from "../horde/runs.js";
import { readGuildRecord, type GuildRecord } from "../social/guilds.js";
import { readListing, type Listing } from "../items/market.js";
import { EMPTY_PREMIUM, readPremium, type PremiumState } from "../premium/premium.js";
import { EMPTY_COLOSSEUM_RECORD, readColosseumRecord, type ColosseumRecord } from "../arena/record.js";
import { isTicketVisible, readTicket, type Ticket } from "../social/tickets.js";
import { TUTORIAL_START, readTutorialStep, type TutorialStepId } from "../progression/tutorial.js";
import { RENAME_COOLDOWN_MS, nextNameKeys, readNameHistory, readNameKeys, type NameHistoryEntry, type NameKey } from "./names.js";

/**
 * Contas de jogador: cadastro com username + e-mail + senha, login por username OU e-mail,
 * e token de sessão para o aparelho entrar direto nas próximas vezes. Ver mmo-docs [INFRA-07].
 *
 * Validação de formato (username, e-mail, senha) fica em `credentials.ts` e é feita ANTES de chamar
 * o store; aqui só se garante unicidade e se guarda/confere os segredos.
 * Username: único e buscado SEM diferenciar maiúsculas (chave normalizada), mas guardado e exibido
 * exatamente como foi digitado.
 */

/** Última posição salva de um jogador (para voltar onde parou). Metros e radianos. */
export interface SavedPosition {
  readonly zone: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotY: number;
}

/** Conta como o resto do servidor a enxerga (sem segredos). */
export interface Account {
  /** Id interno e estável do jogador (8 caracteres). Usado no protocolo para identificar entidades. */
  readonly playerId: string;
  /** Nome exibido acima do personagem, exatamente como foi cadastrado. */
  readonly username: string;
  /** Onde o jogador estava ao sair pela última vez; `null` em conta nova. */
  readonly lastPosition: SavedPosition | null;
  /** Itens vestidos e mochila ([JOGO-04]). Conta nova começa sem itens ({@link starterInventory}). */
  readonly inventory: Inventory;
  /** Corpo do personagem, escolhido uma vez na primeira entrada; `null` = ainda não escolheu. */
  readonly body: BodyType | null;
  /** Nível e XP do personagem ([JOGO-12]). Conta nova/antiga: nível 1, sem XP. */
  readonly progress: Progress;
  /** Contadores do perfil: XP de monstros, jogadores mortos, mortes ([SOC-08]). Conta antiga: tudo zero. */
  readonly stats: PlayerStats;
  /** Contadores do dia e da semana para os rankings ([SOC-07]). Conta antiga: vazio. */
  readonly periods: PeriodCounters;
  /** Amigos (ids de jogador, amizade mútua, [SOC-04]). Conta nova/antiga: nenhum. Fakes de teste não entram aqui. */
  readonly friends: readonly string[];
  /** Configuração social (Sempre/Ocultar pedidos de amizade e convites de grupo, [SOC-04]). Conta antiga: mostra tudo. */
  readonly social: SocialSettings;
  /** Quando saiu por vontade própria da última guilda (ms; espera de 1 h para entrar em outra, [SOC-06]); `null` = nunca. */
  readonly guildLeftAt: number | null;
  /** Diamantes, VIP e o que foi comprado na Loja premium ([JOGO-27]). Conta nova/antiga: nada. */
  readonly premium: PremiumState;
  /** Coliseu ([JOGO-28]): ranking por modo, Pontos, bloqueio da fila, teto diário. Conta nova/antiga: nada. */
  readonly colosseum: ColosseumRecord;
  /** Passo do tutorial da primeira entrada ([JOGO-40]); conta nova começa em {@link TUTORIAL_START}, conta antiga (sem o campo) já concluiu. */
  readonly tutorial: TutorialStepId;
  /** Conta de convidado (e-mail `@convidado.local`, [CLI-05]): fora dos rankings e do Coliseu. */
  readonly guest: boolean;
  /** Quando (ms) trocou de nome pela última vez ([JOGO-38]); `null` = nunca. A próxima troca espera 30 dias. */
  readonly renamedAt: number | null;
  /** Nome atual e nomes antigos ainda reservados para a conta ([JOGO-38]). O 1º é sempre o atual. */
  readonly nameKeys: readonly NameKey[];
  /** Nomes que a conta já usou (só a equipe vê, nos tickets). */
  readonly nameHistory: readonly NameHistoryEntry[];
  /** Moderador ([SOC-10]): vê e atende os tickets. Flag `moderator: true` ligada direto no banco; conta antiga: não. */
  readonly moderator: boolean;
  /**
   * Conta admin ([SOC-10]): também atende os tickets. Flag `admin` guardada na conta, presa ao `playerId` (trocar o
   * nome não dá nem tira admin, [JOGO-38]); liga-se direto no banco, como o moderador.
   */
  readonly admin: boolean;
}

/** `true` se a conta é da equipe dos tickets ([SOC-10]): moderador ou o admin. */
export function isTicketStaff(account: Account): boolean {
  return account.moderator || account.admin;
}

/** O que o prêmio da Horda precisa de uma conta offline ([JOGO-42]): progresso, mochila e VIP/poção. */
/** O que o prêmio do Coliseu precisa de uma conta offline ([JOGO-28]). */
export interface HordeTarget {
  readonly progress: Progress;
  readonly inventory: Inventory;
  /** VIP/poção de XP multiplicam moedas e XP. */
  readonly premium: PremiumState;
}

/** O que o prêmio do Coliseu precisa de uma conta offline ([JOGO-28]). */
export interface ColosseumTarget {
  readonly progress: Progress;
  readonly colosseum: ColosseumRecord;
  /** VIP/poção de XP multiplicam moedas e XP. */
  readonly premium: PremiumState;
}

export interface AuthSuccess {
  readonly ok: true;
  readonly account: Account;
  /** Token secreto de sessão: com ele o aparelho entra sem digitar a senha ({@link AccountStore.resume}). */
  readonly sessionToken: string;
}

/** Motivo de recusa no cadastro. */
export type RegisterFailure = "username_taken" | "email_taken";

/** Resultado de {@link AccountStore.register}. */
export type RegisterResult = AuthSuccess | { readonly ok: false; readonly reason: RegisterFailure };

/** Pedido de troca de nome ao banco ([JOGO-38]): já conferido por `checkRename` e com o preço já tirado de [premium]. */
export interface RenameRequest {
  /** O nome novo (já validado). */
  readonly username: string;
  /** Preço em Diamantes: o saldo guardado precisa ter pelo menos isso (senão `not_enough_diamonds`). */
  readonly price: number;
  /** Estado da Loja depois da cobrança (gravado junto com o nome, na mesma escrita). */
  readonly premium: PremiumState;
  readonly nowMs: number;
  /** `true` = volta a um nome reservado da própria conta: não confere a espera de 30 dias. */
  readonly ignoreCooldown: boolean;
}

/** Recusa da troca de nome pelo banco (nada muda, nada é cobrado). */
export type RenameFailure = "username_taken" | "username_reserved" | "rename_cooldown" | "not_enough_diamonds";

/** Resultado de {@link AccountStore.renameAccount}: os campos novos da conta, ou o motivo. */
export type RenameResult =
  | {
      readonly ok: true;
      readonly username: string;
      readonly renamedAt: number;
      readonly nameKeys: readonly NameKey[];
      readonly nameHistory: readonly NameHistoryEntry[];
    }
  | { readonly ok: false; readonly reason: RenameFailure };

/** Código de recuperar senha guardado na conta ([INFRA-13]); só o hash do código. Tempos em ms (`Date.now()`). */
export interface PasswordResetRecord {
  readonly codeHash: string;
  readonly expiresAt: number;
  /** Códigos errados digitados para este código. */
  readonly attempts: number;
  /** Quando o e-mail foi mandado (freio de reenvio). */
  readonly sentAt: number;
}

/** Conta achada para recuperar a senha: para onde mandar o código e o código pendente. */
export interface ResetTarget {
  readonly playerId: string;
  readonly username: string;
  /** E-mail da conta (como guardado: minúsculas). */
  readonly email: string;
  readonly reset: PasswordResetRecord | null;
}

/** Quantas sessões (aparelhos) uma conta guarda; a mais antiga sai quando passa disso. */
export const MAX_SESSIONS_PER_ACCOUNT = 5;

/** Onde as contas ficam guardadas (MongoDB no jogo, memória nos testes). */
export interface AccountStore {
  /** Cria a conta (dados já validados) e abre uma sessão. Recusa username/e-mail repetido. */
  register(username: string, email: string, password: string): Promise<RegisterResult>;
  /** Confere username OU e-mail + senha e abre uma sessão. `null` = credenciais inválidas (sem dizer qual). */
  login(usernameOrEmail: string, password: string): Promise<AuthSuccess | null>;
  /** Entra com um token de sessão salvo no aparelho. `null` = token desconhecido/encerrado. */
  resume(sessionToken: string): Promise<Account | null>;
  /** Encerra a sessão deste token (logout). Ignora token desconhecido. */
  logout(sessionToken: string): Promise<void>;
  /** Salva a posição do jogador (chamado ao sair da zona). */
  savePosition(playerId: string, position: SavedPosition): Promise<void>;
  /** Salva o inventário (chamado a cada troca aceita). */
  saveInventory(playerId: string, inventory: Inventory): Promise<void>;
  /** Salva nível e XP (chamado quando o jogador ganha XP, [JOGO-12]). */
  saveProgress(playerId: string, progress: Progress): Promise<void>;
  /** Salva os contadores do perfil (matou monstro/jogador, morreu, [SOC-08]) e os do dia/semana ([SOC-07]). */
  saveStats(playerId: string, stats: PlayerStats, periods: PeriodCounters): Promise<void>;
  /**
   * Contas que entram nos rankings ([SOC-07]): as que já pontuaram (XP de monstros ou jogadores mortos), sem as de
   * convidado (e-mail `@convidado.local`).
   */
  rankingSources(): Promise<RankingSource[]>;
  /**
   * Grava o corpo do personagem SE ainda não houver um (a escolha é para sempre) e, junto (na mesma escrita), veste
   * `hand` na mão: a arma inicial escolhida na mesma tela ([CLI-09]; `null` = nenhuma). `true` = gravou; `false` = já
   * tinha (ou conta inexistente) e nada mudou.
   */
  chooseBody(playerId: string, body: BodyType, hand: ItemStack | null): Promise<boolean>;
  /** Grava a amizade de `a` e `b` nas DUAS contas (mútua; repetir não duplica). */
  addFriendship(a: string, b: string): Promise<void>;
  /** Desfaz a amizade de `a` e `b` nas DUAS contas (remoção mútua; ignora quem não era amigo). */
  removeFriendship(a: string, b: string): Promise<void>;
  /** Usernames (como cadastrados) das contas pedidas; id sem conta fica de fora. Lista de amigos offline. */
  usernamesOf(playerIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
  /** Salva a Configuração social da conta ([SOC-04]). */
  saveSocialSettings(playerId: string, settings: SocialSettings): Promise<void>;
  /** Guarda quando o jogador saiu da guilda por vontade própria ([SOC-06]). */
  saveGuildLeftAt(playerId: string, atMs: number): Promise<void>;
  /** Salva o passo do tutorial da conta ([JOGO-40]). */
  saveTutorial(playerId: string, step: TutorialStepId): Promise<void>;
  /** Salva o estado da Loja premium da conta ([JOGO-27]): saldo de Diamantes, VIP, histórico. */
  savePremium(playerId: string, premium: PremiumState): Promise<void>;
  /** Salva Loja premium e inventário numa escrita só (compra que mexe no inventário: aba do Armazém, +10 mochila). */
  savePurchase(playerId: string, premium: PremiumState, inventory: Inventory): Promise<void>;
  /**
   * Troca o nome ([JOGO-38]) de forma atômica: confere saldo e espera, garante que o nome está livre (nem atual nem
   * reservado por outra conta; reserva vencida é liberada) e grava nome, chaves, `renamedAt`, histórico e o `premium`
   * juntos. Nada muda em caso de recusa.
   */
  renameAccount(playerId: string, request: RenameRequest): Promise<RenameResult>;
  /** Nomes antigos (histórico) das contas pedidas, para a equipe nos tickets; conta sem histórico fica de fora. */
  nameHistoriesOf(playerIds: readonly string[]): Promise<ReadonlyMap<string, readonly string[]>>;
  /** Salva os dados do Coliseu da conta ([JOGO-28]). */
  saveColosseum(playerId: string, colosseum: ColosseumRecord): Promise<void>;
  /**
   * Progresso e dados do Coliseu de uma conta lidos do banco (prêmio de quem terminou a partida offline, [JOGO-28]);
   * `null` se a conta não existe.
   */
  loadColosseumTarget(playerId: string): Promise<ColosseumTarget | null>;
  /** Progresso, mochila e Loja premium de uma conta lidos do banco (prêmio da Horda de quem está offline, [JOGO-42]); `null` se não existe. */
  loadHordeTarget(playerId: string): Promise<HordeTarget | null>;
  /**
   * Guarda a corrida de um grupo na Horda ([JOGO-42]). Só fica a **melhor por grupo e dia** (maior horda; empate: quem
   * chegou primeiro): dela saem o diário, o semanal e o global ({@link hordeRanking}).
   */
  saveHordeRun(run: HordeRun): Promise<void>;
  /** Todas as corridas guardadas (uma por grupo e dia), para o ranking da Horda. */
  loadHordeRuns(): Promise<HordeRun[]>;
  /** Todas as guildas (coleção `guilds`), para carregar ao ligar o servidor ([SOC-06]). */
  loadGuilds(): Promise<GuildRecord[]>;
  /** Grava (cria ou substitui) uma guilda. */
  saveGuild(guild: GuildRecord): Promise<void>;
  /** Apaga uma guilda (acabou). */
  deleteGuild(guildId: string): Promise<void>;
  /** Todos os castelos das guildas (coleção `castles`), para carregar ao ligar o servidor ([JOGO-29]). */
  loadCastles(): Promise<CastleRecord[]>;
  /** Grava (cria ou substitui) um castelo. */
  saveCastle(castle: CastleRecord): Promise<void>;
  /** Todos os anúncios do Mercado (coleção `market`), para carregar ao ligar o servidor ([JOGO-25]). */
  loadListings(): Promise<Listing[]>;
  /** Grava (cria ou substitui) um anúncio. */
  saveListing(listing: Listing): Promise<void>;
  /** Apaga um anúncio (cancelado, retirado ou venda velha). */
  deleteListing(listingId: string): Promise<void>;
  /** Tickets que ainda aparecem nas listas em [nowMs] ([SOC-10]): não fechados ou fechados há menos de 7 dias. */
  loadTickets(nowMs: number): Promise<Ticket[]>;
  /** Grava (cria ou substitui) um ticket ([SOC-10]). */
  saveTicket(ticket: Ticket): Promise<void>;
  /**
   * Soma [amount] moedas na conta direto no banco: vendedor OFFLINE no Mercado ([JOGO-25]). Online, as moedas vão
   * pela zona (o progresso dela é que vale e seria gravado por cima).
   */
  addGold(playerId: string, amount: number): Promise<void>;
  /** Conta por username OU e-mail, para recuperar a senha ([INFRA-13]). `null` = não existe. */
  findForReset(usernameOrEmail: string): Promise<ResetTarget | null>;
  /** Grava (ou apaga, com `null`) o código de recuperar senha da conta. */
  saveReset(playerId: string, reset: PasswordResetRecord | null): Promise<void>;
  /** Troca a senha (já validada), apaga o código e ENCERRA todas as sessões da conta. */
  setPassword(playerId: string, password: string): Promise<void>;
  /** `true` se o armazenamento está acessível (usado pelo `/health`). */
  isHealthy(): Promise<boolean>;
}

/** Gera um token de sessão: 32 bytes aleatórios em base64url (não adivinhável). */
export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Gera um id de jogador: 6 bytes aleatórios em base64url (8 caracteres). */
export function generatePlayerId(): string {
  return randomBytes(6).toString("base64url");
}

/**
 * Hash SHA-256 do token de sessão. O banco guarda só o hash: quem ler o banco não consegue entrar
 * na conta. (SHA-256 basta porque o token já é aleatório e longo; senha usa scrypt.)
 */
export function hashSessionToken(sessionToken: string): string {
  return createHash("sha256").update(sessionToken).digest("hex");
}

/** Domínio de e-mail das contas "Entrar como convidado" (teste, [CLI-05]): ficam fora dos rankings ([SOC-07]). */
export const GUEST_EMAIL_DOMAIN = "@convidado.local";

/** `true` se o e-mail (já em minúsculas) é de conta de convidado. */
export function isGuestEmail(emailKey: string): boolean {
  return emailKey.endsWith(GUEST_EMAIL_DOMAIN);
}

/** Registro interno da versão em memória. */
interface MemoryRecord {
  playerId: string;
  username: string;
  usernameKey: string;
  emailKey: string;
  passwordHash: string;
  sessionHashes: string[];
  lastPosition: SavedPosition | null;
  inventory: Inventory;
  body: BodyType | null;
  progress: Progress;
  stats: PlayerStats;
  periods: PeriodCounters;
  friends: string[];
  social: SocialSettings;
  guildLeftAt: number | null;
  premium: PremiumState;
  colosseum: ColosseumRecord;
  tutorial: number;
  passwordReset: PasswordResetRecord | null;
  moderator: boolean;
  admin: boolean;
  renamedAt: number | null;
  nameKeys: NameKey[];
  nameHistory: NameHistoryEntry[];
}

/** Implementação em memória, para testes (não precisa de MongoDB). Mesmas regras da versão Mongo. */
export class InMemoryAccountStore implements AccountStore {
  private readonly records: MemoryRecord[] = [];
  /** Guildas (como a coleção `guilds`), por id. */
  private readonly guilds: Map<string, GuildRecord> = new Map();
  private readonly castles: Map<string, CastleRecord> = new Map();
  /** Anúncios do Mercado (como a coleção `market`), por id. */
  private readonly listings: Map<string, Listing> = new Map();
  /** Tickets (como a coleção `tickets`), por id. */
  private readonly tickets: Map<string, Ticket> = new Map();
  /** Corridas da Horda (como a coleção `horde_runs`): a melhor de cada grupo por dia. */
  private readonly hordeRuns: Map<string, HordeRun> = new Map();

  /**
   * [newInventory] = com que inventário uma conta nasce (padrão: o do jogo, {@link starterInventory}, sem itens). Os
   * testes que precisam vestir algo passam o kit completo (`fullKitInventory`).
   */
  constructor(private readonly newInventory: () => Inventory = starterInventory) {}

  async register(username: string, email: string, password: string): Promise<RegisterResult> {
    const usernameKey: string = normalizeKey(username);
    const emailKey: string = normalizeKey(email);
    if (this.nameHolder(usernameKey, Date.now(), null) !== null) return { ok: false, reason: "username_taken" };
    if (this.records.some((r) => r.emailKey === emailKey)) return { ok: false, reason: "email_taken" };
    const record: MemoryRecord = {
      playerId: generatePlayerId(),
      username: username.trim(),
      usernameKey,
      emailKey,
      passwordHash: await hashPassword(password),
      sessionHashes: [],
      lastPosition: null,
      inventory: this.newInventory(),
      body: null,
      progress: STARTING_PROGRESS,
      stats: STARTING_STATS,
      periods: EMPTY_PERIODS,
      friends: [],
      social: DEFAULT_SOCIAL_SETTINGS,
      guildLeftAt: null,
      premium: EMPTY_PREMIUM,
      colosseum: EMPTY_COLOSSEUM_RECORD,
      tutorial: TUTORIAL_START,
      passwordReset: null,
      moderator: false,
      admin: false,
      renamedAt: null,
      nameKeys: [{ key: usernameKey, username: username.trim(), until: null }],
      nameHistory: [],
    };
    this.records.push(record);
    return this.openSession(record);
  }

  async login(usernameOrEmail: string, password: string): Promise<AuthSuccess | null> {
    const key: string = normalizeKey(usernameOrEmail);
    const record: MemoryRecord | undefined = this.records.find((r) => r.usernameKey === key || r.emailKey === key);
    if (record === undefined || !(await verifyPassword(password, record.passwordHash))) return null;
    return this.openSession(record);
  }

  async resume(sessionToken: string): Promise<Account | null> {
    const hash: string = hashSessionToken(sessionToken);
    const record: MemoryRecord | undefined = this.records.find((r) => r.sessionHashes.includes(hash));
    return record === undefined ? null : InMemoryAccountStore.toAccount(record);
  }

  async logout(sessionToken: string): Promise<void> {
    const hash: string = hashSessionToken(sessionToken);
    for (const record of this.records) record.sessionHashes = record.sessionHashes.filter((h) => h !== hash);
  }

  async savePosition(playerId: string, position: SavedPosition): Promise<void> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record !== undefined) record.lastPosition = position;
  }

  async saveInventory(playerId: string, inventory: Inventory): Promise<void> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record !== undefined) record.inventory = inventory;
  }

  async saveProgress(playerId: string, progress: Progress): Promise<void> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record !== undefined) record.progress = progress;
  }

  async saveStats(playerId: string, stats: PlayerStats, periods: PeriodCounters): Promise<void> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record === undefined) return;
    record.stats = stats;
    record.periods = periods;
  }

  async rankingSources(): Promise<RankingSource[]> {
    return this.records
      .filter((r) => !isGuestEmail(r.emailKey) && (r.stats.monsterXp > 0 || r.stats.kills > 0 || r.colosseum !== EMPTY_COLOSSEUM_RECORD))
      .map((r) => ({ id: r.playerId, name: r.username, stats: readStats(r.stats), periods: readPeriods(r.periods), colosseum: readColosseumRecord(r.colosseum) }));
  }

  async chooseBody(playerId: string, body: BodyType, hand: ItemStack | null): Promise<boolean> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record === undefined || record.body !== null) return false;
    record.body = body;
    if (hand !== null) record.inventory = { ...record.inventory, equipped: { ...record.inventory.equipped, hand } };
    return true;
  }

  async addFriendship(a: string, b: string): Promise<void> {
    for (const [self, other] of [[a, b], [b, a]] as const) {
      const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === self);
      if (record !== undefined && !record.friends.includes(other)) record.friends = [...record.friends, other];
    }
  }

  async removeFriendship(a: string, b: string): Promise<void> {
    for (const [self, other] of [[a, b], [b, a]] as const) {
      const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === self);
      if (record !== undefined) record.friends = record.friends.filter((id) => id !== other);
    }
  }

  async usernamesOf(playerIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const names: Map<string, string> = new Map();
    for (const record of this.records) if (playerIds.includes(record.playerId)) names.set(record.playerId, record.username);
    return names;
  }

  async saveSocialSettings(playerId: string, settings: SocialSettings): Promise<void> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record !== undefined) record.social = settings;
  }

  async saveGuildLeftAt(playerId: string, atMs: number): Promise<void> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record !== undefined) record.guildLeftAt = atMs;
  }

  async savePremium(playerId: string, premium: PremiumState): Promise<void> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record !== undefined) record.premium = premium;
  }

  async savePurchase(playerId: string, premium: PremiumState, inventory: Inventory): Promise<void> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record === undefined) return;
    record.premium = premium;
    record.inventory = inventory;
  }

  /**
   * Quem segura a chave de nome [key] em [nowMs] (atual ou reserva valendo), fora [except]; reservas vencidas de
   * outros são liberadas aqui. `null` = livre.
   */
  private nameHolder(key: string, nowMs: number, except: string | null): { readonly record: MemoryRecord; readonly reserved: boolean } | null {
    for (const record of this.records) {
      if (record.playerId === except) continue;
      if (record.usernameKey === key) return { record, reserved: false };
      const entry: NameKey | undefined = record.nameKeys.find((candidate) => candidate.key === key);
      if (entry === undefined) continue;
      if (entry.until !== null && entry.until <= nowMs) {
        record.nameKeys = record.nameKeys.filter((candidate) => candidate !== entry);
        continue;
      }
      return { record, reserved: entry.until !== null };
    }
    return null;
  }

  // Sem `await` entre conferir e gravar: atômico no JS (como o filtro + índice único no Mongo).
  async renameAccount(playerId: string, request: RenameRequest): Promise<RenameResult> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record === undefined) return { ok: false, reason: "username_taken" };
    const key: string = normalizeKey(request.username);
    const holder = this.nameHolder(key, request.nowMs, playerId);
    if (holder !== null) return { ok: false, reason: holder.reserved ? "username_reserved" : "username_taken" };
    if (record.premium.diamonds < request.price) return { ok: false, reason: "not_enough_diamonds" };
    if (!request.ignoreCooldown && record.renamedAt !== null && record.renamedAt + RENAME_COOLDOWN_MS > request.nowMs) {
      return { ok: false, reason: "rename_cooldown" };
    }
    const oldName: string = record.username;
    record.nameKeys = nextNameKeys(readNameKeys(record.nameKeys, oldName), oldName, request.username, request.nowMs);
    record.nameHistory = [...record.nameHistory, { username: oldName, until: request.nowMs }];
    record.username = request.username.trim();
    record.usernameKey = key;
    record.renamedAt = request.nowMs;
    record.premium = request.premium;
    return { ok: true, username: record.username, renamedAt: request.nowMs, nameKeys: record.nameKeys, nameHistory: record.nameHistory };
  }

  async nameHistoriesOf(playerIds: readonly string[]): Promise<ReadonlyMap<string, readonly string[]>> {
    const result: Map<string, readonly string[]> = new Map();
    for (const record of this.records) {
      if (playerIds.includes(record.playerId) && record.nameHistory.length > 0) result.set(record.playerId, record.nameHistory.map((entry) => entry.username));
    }
    return result;
  }

  async saveTutorial(playerId: string, step: TutorialStepId): Promise<void> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record !== undefined) record.tutorial = step;
  }

  async saveColosseum(playerId: string, colosseum: ColosseumRecord): Promise<void> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record !== undefined) record.colosseum = colosseum;
  }

  async loadColosseumTarget(playerId: string): Promise<ColosseumTarget | null> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    return record === undefined
      ? null
      : { progress: readProgress(record.progress), colosseum: readColosseumRecord(record.colosseum), premium: readPremium(record.premium) };
  }

  async loadHordeTarget(playerId: string): Promise<HordeTarget | null> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    return record === undefined ? null : { progress: readProgress(record.progress), inventory: readInventory(record.inventory), premium: readPremium(record.premium) };
  }

  async saveHordeRun(run: HordeRun): Promise<void> {
    const key = `${run.groupKey}#${run.dayKey}`;
    const current: HordeRun | undefined = this.hordeRuns.get(key);
    if (current === undefined || isBetterRun(run, current)) this.hordeRuns.set(key, run);
  }

  async loadHordeRuns(): Promise<HordeRun[]> {
    return Array.from(this.hordeRuns.values(), (run) => readHordeRun(run)).filter((run): run is HordeRun => run !== null);
  }

  async loadGuilds(): Promise<GuildRecord[]> {
    return Array.from(this.guilds.values(), (guild) => readGuildRecord(guild)).filter((g): g is GuildRecord => g !== null);
  }

  async saveGuild(guild: GuildRecord): Promise<void> {
    this.guilds.set(guild.id, guild);
  }

  async deleteGuild(guildId: string): Promise<void> {
    this.guilds.delete(guildId);
  }

  async loadCastles(): Promise<CastleRecord[]> {
    return Array.from(this.castles.values(), (castle) => readCastleRecord(castle)).filter((c): c is CastleRecord => c !== null);
  }

  async saveCastle(castle: CastleRecord): Promise<void> {
    this.castles.set(castle.mapId, castle);
  }

  async loadListings(): Promise<Listing[]> {
    return Array.from(this.listings.values(), (listing) => readListing(listing)).filter((l): l is Listing => l !== null);
  }

  async saveListing(listing: Listing): Promise<void> {
    this.listings.set(listing.id, listing);
  }

  async deleteListing(listingId: string): Promise<void> {
    this.listings.delete(listingId);
  }

  async loadTickets(nowMs: number): Promise<Ticket[]> {
    return Array.from(this.tickets.values(), (ticket) => readTicket(ticket)).filter((t): t is Ticket => t !== null && isTicketVisible(t, nowMs));
  }

  async saveTicket(ticket: Ticket): Promise<void> {
    this.tickets.set(ticket.id, ticket);
  }

  /** Só testes: liga/desliga a flag de moderador ([SOC-10]; no jogo é direto no banco). Vale no próximo login. */
  setModerator(playerId: string, moderator: boolean): void {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record !== undefined) record.moderator = moderator;
  }

  /** Só testes: liga/desliga a flag de admin ([SOC-10]; no jogo é direto no banco). Vale no próximo login. */
  setAdmin(playerId: string, admin: boolean): void {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record !== undefined) record.admin = admin;
  }

  async addGold(playerId: string, amount: number): Promise<void> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record !== undefined) record.progress = { ...record.progress, gold: record.progress.gold + amount };
  }

  async findForReset(usernameOrEmail: string): Promise<ResetTarget | null> {
    const key: string = normalizeKey(usernameOrEmail);
    const record: MemoryRecord | undefined = this.records.find((r) => r.usernameKey === key || r.emailKey === key);
    return record === undefined ? null : { playerId: record.playerId, username: record.username, email: record.emailKey, reset: record.passwordReset };
  }

  async saveReset(playerId: string, reset: PasswordResetRecord | null): Promise<void> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record !== undefined) record.passwordReset = reset;
  }

  async setPassword(playerId: string, password: string): Promise<void> {
    const record: MemoryRecord | undefined = this.records.find((r) => r.playerId === playerId);
    if (record === undefined) return;
    record.passwordHash = await hashPassword(password);
    record.sessionHashes = [];
    record.passwordReset = null;
  }

  async isHealthy(): Promise<boolean> {
    return true;
  }

  private openSession(record: MemoryRecord): AuthSuccess {
    const sessionToken: string = generateSessionToken();
    record.sessionHashes = [...record.sessionHashes, hashSessionToken(sessionToken)].slice(-MAX_SESSIONS_PER_ACCOUNT);
    return { ok: true, account: InMemoryAccountStore.toAccount(record), sessionToken };
  }

  private static toAccount(record: MemoryRecord): Account {
    return {
      playerId: record.playerId,
      username: record.username,
      lastPosition: record.lastPosition,
      inventory: readInventory(record.inventory),
      body: record.body,
      progress: readProgress(record.progress),
      stats: readStats(record.stats),
      periods: readPeriods(record.periods),
      friends: readFriendIds(record.friends),
      social: readSocialSettings(record.social),
      guildLeftAt: record.guildLeftAt,
      premium: readPremium(record.premium),
      colosseum: readColosseumRecord(record.colosseum),
      tutorial: readTutorialStep(record.tutorial),
      guest: isGuestEmail(record.emailKey),
      moderator: record.moderator,
      admin: record.admin,
      renamedAt: record.renamedAt,
      nameKeys: readNameKeys(record.nameKeys, record.username),
      nameHistory: readNameHistory(record.nameHistory),
    };
  }
}
