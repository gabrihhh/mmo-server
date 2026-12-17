import { say, type ServerText } from "./i18n/text.js";
import type { Progress } from "./progression/level.js";
import { Colosseum, type ColosseumOptions } from "./arena/colosseum.js";
import { Horde, type HordeOptions } from "./horde/horde.js";
import type { HordeMatch, HordeMatchResult } from "./horde/match.js";
import { giveHordeBag, hasRoomForHordeBag, openHordeBag, type HordeBagOpenResult } from "./horde/bag.js";
import { hordeReward, type HordeReward } from "./horde/rewards.js";
import { makeRun } from "./horde/runs.js";
import { addGold, addXp } from "./progression/level.js";
import type { AbandonReason, ArenaMatch, ArenaMatchResult } from "./arena/match.js";
import { loadoutOf, teamSize, type ColosseumMode } from "./arena/build.js";
import { ABANDON_BAN_MS, applyMatchToRecord, withBan, type ColosseumRecord } from "./arena/record.js";
import {
  DAILY_REWARD_LIMIT,
  applyRewardToProgress,
  colosseumReward,
  rewardsToday,
  type ColosseumReward,
} from "./arena/rewards.js";
import { inSafeZone } from "./combat/pvp.js";
import type { PlayerStats } from "./progression/stats.js";
import { hordeRankRows } from "./horde/runs.js";
import { RANKING_PERIODS, RankingBoards, addToPeriods, secondsUntilReset, type PeriodCounters, type RankRow, type RankingCategory, type RankingPeriod } from "./progression/ranking.js";
import type { AttributeId } from "./items/attributes.js";
import { upgradeCost, type UpgradeFailure } from "./items/upgrade.js";
import { adminGive, adminUpgradeEquipped, findItemId, parseAdminAttribute, parseAdminSlot, type AdminGiveResult, type AdminUpgradeResult } from "./items/adminItems.js";
import { adminHint, type AdminHint } from "./items/adminHints.js";
import {
  TUTORIAL_BASE_CHANCE,
  TUTORIAL_FALLBACK_WEAPON,
  TUTORIAL_FIELD_ZONE,
  TUTORIAL_FRAGMENTS,
  TUTORIAL_REWARD,
  TUTORIAL_STONE,
  TUTORIAL_TARGET_LEVEL,
  TutorialStep,
  isAckStep,
  isTutorialActive,
  nextTutorialStep,
  readTutorialStep,
  type TutorialStepId,
} from "./progression/tutorial.js";
import {
  PREMIUM_PACKS,
  PREMIUM_PRODUCTS,
  bonusMarketSlots,
  bonusStorageTabs,
  buyProduct,
  chargeProduct,
  isProductReleased,
  ownsProduct,
  type PremiumProduct,
  creditPack,
  getPremiumPack,
  getPremiumProduct,
  rewardMultipliers,
  useDeathProtection,
  type PremiumFailure,
  type PremiumState,
} from "./premium/premium.js";
import { BRT_OFFSET_MS, discountOf, discounted, priceOf, showcaseAt, type Offer } from "./premium/showcase.js";
import { buyPrice, shopItems, type ShopFailure } from "./items/shop.js";
import type { StorageFailure } from "./items/storage.js";
import { ChatLimiter, cleanChatText, type ChatCheck } from "./social/chat.js";
import { MARKET_PAGE_SIZE, MAX_LISTINGS, Market, isValidPrice, listingFee, listingStatus, type Listing, type MarketFailure } from "./items/market.js";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { monitorEventLoopDelay, type IntervalHistogram } from "node:perf_hooks";
import { randomBytes } from "node:crypto";
import { WebSocketServer, WebSocket, type RawData } from "ws";

import {
  ClientMessageType,
  CloseCode,
  ErrorCode,
  PROTOCOL_VERSION,
  RANKING_REFRESH_SECONDS,
  ServerMessageType,
  encodeServerMessage,
  parseClientMessage,
  type BodyType,
  type AttributesData,
  type GuildInfoView,
  type ProfileVisibility,
  type AttributesView,
  type ClientBuild,
  type ClientMessage,
  type JoinData,
  type LoginData,
  type PlayerSnapshot,
  type PasswordResetConfirmData,
  type PasswordResetRequestData,
  type RegisterData,
  type ResumeData,
  type EquipSlotName,
  type FriendView,
  type ServerMessage,
  type SocialSettings,
  type DeathItemView,
  type ItemView,
  type PremiumData,
  type ShowcaseOfferView,
  type WardrobeSetData,
  type ChatSendData,
  type MarketItemRef,
  type MarketListingView,
  type MarketResultData,
  type TicketCreateData,
  type TicketResultData,
  type TicketView,
  type ChatRefusedReason,
  type ColosseumInfoData,
} from "./net/protocol.js";
import { FriendRequests, type FriendFailure, type FriendResult } from "./social/friends.js";
import {
  ARENA_BARRIER_GAP,
  Zone,
  type CastFailure,
  type CastResult,
  type ChestFailure,
  type DeathInfo,
  type JoinResult,
  type NetStats,
  type SpawnPoint,
  type TakenLoot,
  type ZoneConfig,
} from "./zones/Zone.js";
import type { LootEntry } from "./items/loot.js";
import { levelXp, type FusionFailure } from "./items/fusion.js";
import { breakEquipped, rollDeathItem, type ItemRoll } from "./combat/death.js";
import { PLAYER_RESPAWN_SECONDS } from "./combat/stats.js";
import { LOBBY_ZONE_ID, ZONE_CONFIGS } from "./zones/zones.js";
import { WORLD_MAPS, exitView, type ZoneExit } from "./zones/world.js";
import type { GroupFailure, GroupResult } from "./zones/groups.js";
import type { TradeFailure, TradeResult } from "./zones/trades.js";
import type { BagInfo } from "./castles/bags.js";
import { CASTLE_CHEST_RANGE } from "./castles/castleLayout.js";
import { CASTLE_ALERT_COOLDOWN_MS, CASTLE_SAVE_EVERY_MS, Castles, type CastleRecord, type TakeBagResult } from "./castles/castles.js";
import { Guilds, type GuildRecord, type GuildFailure, type GuildResult } from "./social/guilds.js";
import { TICK_RATE_HZ } from "./sim/movement.js";
import {
  isGuestEmail,
  isTicketStaff,
  type Account,
  type AccountStore,
  type AuthSuccess,
  type RegisterResult,
  type RenameFailure,
  type SavedPosition,
} from "./accounts/AccountStore.js";
import {
  MAX_OPEN_TICKETS,
  TICKET_DEVICE_MAX,
  TICKET_TEXT_MAX,
  TICKET_TITLE_MAX,
  Tickets,
  cleanTicketText,
  type Ticket,
  type TicketFailure,
} from "./social/tickets.js";
import { PasswordReset, type ResetConfirmResult, type ResetRequestResult } from "./accounts/passwordReset.js";
import { LogMailer, type Mailer } from "./mail/mailer.js";
import { EQUIP_SLOTS, getItem, type EquipSlot } from "./items/catalog.js";
import { isValidEmail, isValidPassword, isValidUsername, normalizeKey } from "./accounts/credentials.js";
import {
  RENAME_COOLDOWN_MS,
  activeReservations,
  checkRename,
  isForbiddenUsername,
  renameAvailableAt,
  type RenameCheckFailure,
} from "./accounts/names.js";
import { EMPTY_WARDROBE, changeWardrobe } from "./premium/cosmetics.js";
import { DEFAULT_UPDATES_DIR, UPDATES_ROUTE, serveUpdateFile } from "./http/updates.js";
import { DEFAULT_UPDATE_POLL_MS, UpdateWatcher } from "./http/updateWatcher.js";
import {
  BAG_BONUS_SLOTS,
  BAG_CAPACITY,
  bagCapacityOf,
  addToBag,
  consumablesOf,
  setConsumable,
  itemNameOf,
  mergeIntoBag,
  splitStack,
  stackCount,
  attributeEffectsOf,
  basicAttackOf,
  bonusHpOf,
  equip,
  equippedAbilities,
  lookLevelsOf,
  lookOf,
  moveInBag,
  destroyItem,
  unequip,
  type InventoryFailure,
  type InventoryResult,
  type Inventory,
  type ItemStack,
  newItemUid,
} from "./items/inventory.js";
import { inventoryView, itemView, lootViews, recipeViews } from "./items/view.js";
import { countInBag, craft, getRecipe, removeFromBag, type CraftFailure, type CraftResult, type CraftStation } from "./items/crafting.js";
import { MAX_STACK, getStackable } from "./items/stackables.js";
import { sortBag } from "./items/bagLayout.js";

/** Opções do {@link GameServer}. Os padrões servem para produção; os testes usam valores menores. */
export interface GameServerOptions {
  /** Onde ficam as contas (MongoDB no jogo, memória nos testes). Obrigatório. */
  readonly accounts: AccountStore;
  /** Zonas criadas ao subir. Padrão: {@link ZONE_CONFIGS}. */
  readonly zones?: readonly ZoneConfig[];
  /** Intervalo do ping de heartbeat, em ms. Quem não responder até o próximo é desconectado. Padrão: 10 000 ms. */
  readonly heartbeatIntervalMs?: number;
  /** Escreve as entradas/saídas no console. Padrão: `true`. */
  readonly log?: boolean;
  /** Pasta servida em `/updates/` (manifesto + pacotes do jogo). Padrão: `updates`. Ver mmo-docs [INFRA-08]. */
  readonly updatesDir?: string;
  /**
   * De quanto em quanto (ms) conferir se um manifesto de `updatesDir` mudou, além do `fs.watch` (ver
   * `src/http/updateWatcher.ts`). Padrão: {@link DEFAULT_UPDATE_POLL_MS}.
   */
  readonly updatePollIntervalMs?: number;
  /** Envio do código de recuperar senha ([INFRA-13]). Padrão: {@link LogMailer} (escreve no log). */
  readonly mailer?: Mailer;
  /**
   * Aceita a compra de TESTE dos pacotes de Diamantes ([JOGO-27]): Diamantes de graça, só para desenvolver. NUNCA ligar
   * em produção. Padrão: `false` (o `index.ts` liga com `PREMIUM_TEST_PURCHASES=1`).
   */
  readonly testPurchases?: boolean;
  /** Tempos/sorteio do Coliseu ([JOGO-28]); os testes encurtam. Padrão: os do jogo. */
  readonly colosseum?: ColosseumOptions;
  /** Tempos/sorteio da Horda ([JOGO-42]); os testes encurtam. Padrão: os do jogo. */
  readonly horde?: HordeOptions;
}

/** Tamanho máximo de uma mensagem do cliente, em bytes. Maior que isso, o `ws` fecha a conexão (1009). */
const MAX_MESSAGE_BYTES = 4096;

/**
 * Espera entre mandar a mensagem que explica um fechamento (`error` da recusa, `update_required`) e fechar a conexão,
 * em ms. O `WebSocketPeer` do Godot DESCARTA as mensagens que chegam junto com o close (testado em 2026-11-14): sem a
 * espera o cliente nunca via o motivo. O cliente v16 fecha sozinho ao receber `update_required`; isto é a garantia.
 */
export const CLOSE_DELAY_MS = 1000;

/** Falhas de login/sessão aceitas por conexão antes de fechá-la (freio contra adivinhar senha). */
export const MAX_AUTH_FAILURES = 5;

/**
 * No relógio de ticks ({@link GameServer.startTimers}): quantos ticks atrasados roda de uma vez para alcançar o tempo;
 * mais atrasado que isso (servidor travou), retoma do agora em vez de despejar uma rajada de ticks.
 */
const MAX_TICK_CATCHUP = 5;

/** Uma conexão WebSocket aberta. */
interface Session {
  /** Id da conexão (só para log/diagnóstico; o jogo usa o `playerId`). */
  readonly connectionId: string;
  readonly socket: WebSocket;
  /** Conta autenticada nesta conexão; `null` até `register`/`login`/`resume` darem certo. */
  account: Account | null;
  /** Token de sessão desta conexão (para o `logout` encerrá-lo); `null` sem autenticação. */
  sessionToken: string | null;
  /** Autenticação em andamento (consulta ao banco/hash de senha). */
  authenticating: boolean;
  /** Quantas autenticações falharam nesta conexão. */
  authFailures: number;
  /** Zona em que entrou; `null` até o `join` ser aceito. */
  zone: Zone | null;
  /** Respondeu ao último ping do heartbeat. */
  alive: boolean;
  /** Quando a conexão abriu (ms, `Date.now()`): o log da saída diz quanto tempo durou. */
  readonly openedAt: number;
  /** Por que o servidor derrubou (heartbeat sem resposta, erro do socket); `null` = o outro lado fechou/caiu. */
  dropReason: string | null;
  /** Pacote do jogo que o cliente disse rodar na autenticação ([INFRA-08]); `null` = não disse (dev/antigo). */
  client: ClientBuild | null;
  /** Já foi recusada/mandada atualizar e vai fechar em {@link CLOSE_DELAY_MS}: as mensagens dela são ignoradas. */
  closing: boolean;
  /** Ping de verdade (ms) medido pelo ping/pong do WebSocket desde o último resumo de rede ([INFRA-12]). */
  readonly rttSamples: number[];
  /**
   * Partida do Coliseu em que está ([JOGO-28]); `null` = fora. Com partida, `zone` é a arena dela: input, ataque,
   * cartas e inspecionar vão para lá; o resto do que mexe na conta é recusado com `in_colosseum`.
   */
  arena: ArenaMatch | null;
  /**
   * Partida da Horda em que está ([JOGO-42]); `null` = fora. Com partida, `zone` é a arena dela. Diferente da arena do
   * Coliseu: a conta é a real (mochila, poções, equipar); só o que a lista {@link BLOCKED_IN_HORDE} diz é recusado.
   */
  horde: HordeMatch | null;
  /**
   * Compra/troca de nome da Loja premium em andamento ([JOGO-27]): outras compras, equipar e o Guarda-roupa são
   * recusados com `purchase_pending` até a resposta (uma compra por vez por conexão).
   */
  purchasePending: boolean;
}

/** Resultado vazio do Coliseu (partida anulada para quem não abandonou). */
const NO_COLOSSEUM_REWARD: ColosseumReward = { gold: 0, xp: 0, points: 0, ratingDelta: 0, rewarded: false };

/** Mensagens recusadas com `in_colosseum` dentro da arena ([JOGO-28]): nada da conta muda lá dentro. */
const BLOCKED_IN_ARENA: ReadonlySet<string> = new Set<string>([
  ClientMessageType.Equip,
  ClientMessageType.Unequip,
  ClientMessageType.Upgrade,
  ClientMessageType.Fuse,
  ClientMessageType.ChestOpen,
  ClientMessageType.ChestTake,
  ClientMessageType.ChestTakeAll,
  ClientMessageType.BagMove,
  ClientMessageType.BagSort,
  ClientMessageType.BagSplit,
  ClientMessageType.ItemDestroy,
  ClientMessageType.GatherStart,
  ClientMessageType.Craft,
  ClientMessageType.ConsumableSet,
  ClientMessageType.ConsumableUse,
  ClientMessageType.ShopOpen,
  ClientMessageType.ShopBuy,
  ClientMessageType.ShopSell,
  ClientMessageType.PremiumOpen,
  ClientMessageType.PremiumBuy,
  ClientMessageType.PremiumPack,
  ClientMessageType.PremiumRename,
  ClientMessageType.StoragePut,
  ClientMessageType.StorageTake,
  ClientMessageType.StorageBuyTab,
  ClientMessageType.MarketList,
  ClientMessageType.MarketMine,
  ClientMessageType.MarketSell,
  ClientMessageType.MarketBuy,
  ClientMessageType.MarketCancel,
  ClientMessageType.TradeRequest,
  ClientMessageType.TradeAnswer,
  ClientMessageType.TradeOffer,
  ClientMessageType.TradeConfirm,
  ClientMessageType.TradeCancel,
  ClientMessageType.GroupInvite,
  ClientMessageType.GroupAnswer,
  ClientMessageType.GroupKick,
  ClientMessageType.GroupLeave,
  ClientMessageType.GuildCreate,
  ClientMessageType.Respawn,
  ClientMessageType.ColosseumQueue,
  ClientMessageType.HordeQueue,
  ClientMessageType.HordeBagOpen,
]);

/**
 * Mensagens recusadas com `in_horde` dentro da Horda ([JOGO-42]): loja, premium, mercado, armazém, troca, grupo, guilda,
 * craft, coleta, baú, fusão/melhoria e abrir a sacola. **Liberados**: equipar/desequipar, mexer na mochila e poções.
 */
const BLOCKED_IN_HORDE: ReadonlySet<string> = new Set<string>([
  ClientMessageType.Upgrade,
  ClientMessageType.Fuse,
  ClientMessageType.ChestOpen,
  ClientMessageType.ChestTake,
  ClientMessageType.ChestTakeAll,
  ClientMessageType.GatherStart,
  ClientMessageType.Craft,
  ClientMessageType.ShopOpen,
  ClientMessageType.ShopBuy,
  ClientMessageType.ShopSell,
  ClientMessageType.PremiumOpen,
  ClientMessageType.PremiumBuy,
  ClientMessageType.PremiumPack,
  ClientMessageType.PremiumRename,
  ClientMessageType.StoragePut,
  ClientMessageType.StorageTake,
  ClientMessageType.StorageBuyTab,
  ClientMessageType.MarketList,
  ClientMessageType.MarketMine,
  ClientMessageType.MarketSell,
  ClientMessageType.MarketBuy,
  ClientMessageType.MarketCancel,
  ClientMessageType.TradeRequest,
  ClientMessageType.TradeAnswer,
  ClientMessageType.TradeOffer,
  ClientMessageType.TradeConfirm,
  ClientMessageType.TradeCancel,
  ClientMessageType.GroupInvite,
  ClientMessageType.GroupAnswer,
  ClientMessageType.GroupKick,
  ClientMessageType.GroupLeave,
  ClientMessageType.GuildCreate,
  ClientMessageType.Respawn,
  ClientMessageType.ColosseumQueue,
  ClientMessageType.HordeQueue,
  ClientMessageType.HordeBagOpen,
]);

/**
 * Recusado "Em combate" ([JOGO-33], `Zone.inCombat`): troca de item e tudo que abre tela de serviço (Ferreiro, Armazém,
 * Mercado, Loja premium, baú), troca entre jogadores e o teleporte. `trade_answer` só é recusado quando aceita
 * (recusar um pedido vale sempre); `trade_cancel` vale sempre.
 */
const BLOCKED_IN_COMBAT: ReadonlySet<string> = new Set<string>([
  ClientMessageType.Equip,
  ClientMessageType.Unequip,
  ClientMessageType.BagMove,
  ClientMessageType.BagSort,
  ClientMessageType.BagSplit,
  ClientMessageType.ItemDestroy,
  ClientMessageType.Craft,
  ClientMessageType.ConsumableSet,
  ClientMessageType.Upgrade,
  ClientMessageType.Fuse,
  ClientMessageType.ChestOpen,
  ClientMessageType.ChestTake,
  ClientMessageType.ChestTakeAll,
  ClientMessageType.ShopOpen,
  ClientMessageType.ShopBuy,
  ClientMessageType.ShopSell,
  ClientMessageType.PremiumOpen,
  ClientMessageType.PremiumBuy,
  ClientMessageType.PremiumPack,
  ClientMessageType.PremiumRename,
  ClientMessageType.WardrobeSet,
  ClientMessageType.StoragePut,
  ClientMessageType.StorageTake,
  ClientMessageType.StorageBuyTab,
  ClientMessageType.MarketList,
  ClientMessageType.MarketMine,
  ClientMessageType.MarketSell,
  ClientMessageType.MarketBuy,
  ClientMessageType.MarketCancel,
  ClientMessageType.TradeRequest,
  ClientMessageType.TradeOffer,
  ClientMessageType.TradeConfirm,
]);

/** Recusado com `purchase_pending` enquanto uma compra da Loja premium desta conexão não terminou ([JOGO-27]). */
const PURCHASE_LOCKED: ReadonlySet<string> = new Set<string>([
  ClientMessageType.PremiumBuy,
  ClientMessageType.PremiumPack,
  ClientMessageType.PremiumRename,
  ClientMessageType.WardrobeSet,
  ClientMessageType.Equip,
  ClientMessageType.Unequip,
]);

/** A cada quantos ms o servidor mede o ping de cada um (ping/pong do WebSocket com a hora dentro). */
const RTT_PROBE_MS = 1000;
/** A cada quantos ms vai para o log o resumo de rede de cada jogador na zona ([INFRA-12]). */
const NET_REPORT_MS = 10_000;

/** Como a autenticação aconteceu (só para o log). */
type AuthKind = "cadastro" | "login" | "sessão";

/** Códigos de erro de autenticação que têm frase própria. */
type AuthErrorCode =
  | typeof ErrorCode.InvalidUsername
  | typeof ErrorCode.InvalidEmail
  | typeof ErrorCode.InvalidPassword
  | typeof ErrorCode.UsernameTaken
  | typeof ErrorCode.UsernameForbidden
  | typeof ErrorCode.EmailTaken
  | typeof ErrorCode.InvalidCredentials
  | typeof ErrorCode.InvalidSession
  | typeof ErrorCode.InvalidResetCode;

/** Frase (por chave, [INFRA-15]) de cada erro de autenticação. */
const AUTH_MESSAGES: Readonly<Record<AuthErrorCode, ServerText>> = {
  [ErrorCode.InvalidUsername]: say("srv.auth.invalid_username"),
  [ErrorCode.InvalidEmail]: say("srv.auth.invalid_email"),
  [ErrorCode.InvalidPassword]: say("srv.auth.invalid_password"),
  [ErrorCode.UsernameTaken]: say("srv.auth.username_taken"),
  [ErrorCode.UsernameForbidden]: say("srv.auth.username_forbidden"),
  [ErrorCode.EmailTaken]: say("srv.auth.email_taken"),
  [ErrorCode.InvalidCredentials]: say("srv.auth.invalid_credentials"),
  [ErrorCode.InvalidSession]: say("srv.auth.invalid_session"),
  [ErrorCode.InvalidResetCode]: say("srv.auth.invalid_reset_code"),
} as const;

/**
 * Servidor do jogo: HTTP (`GET /health`, `GET /updates/*`) + WebSocket na mesma porta.
 *
 * Cada conexão vira uma {@link Session}: primeiro autentica (`register`, `login` ou `resume`,
 * mmo-docs [INFRA-07]), depois entra numa {@link Zone} com `join` (na última posição salva, se houver).
 * Ao sair, a posição é salva. Uma conta tem no máximo uma conexão: entrar de novo derruba a antiga.
 * Protocolo: `src/net/protocol.ts` e mmo-docs [INFRA-04].
 */
export class GameServer {
  private readonly http: Server;
  private readonly wss: WebSocketServer;
  private readonly zones: Map<string, Zone> = new Map();
  private readonly sessions: Set<Session> = new Set();
  /** Anti-spam e relógio do Global do chat ([SOC-09]). */
  private readonly chatLimiter: ChatLimiter = new ChatLimiter();
  /** Sessão autenticada de cada jogador. Garante uma conexão por conta. */
  private readonly online: Map<string, Session> = new Map();
  private readonly options: Required<GameServerOptions>;
  /** Recuperar senha por código no e-mail ([INFRA-13]). */
  private readonly passwordReset: PasswordReset;
  /** Pedidos de amizade pendentes (só na memória; amizade vale entre zonas, [SOC-04]). */
  private readonly friendRequests: FriendRequests;
  /** Guildas ([SOC-06]): todas na memória (carregadas em {@link listen}), gravadas no banco a cada mudança. */
  private readonly guilds: Guilds;
  /** Castelos das guildas: dono, cofre e bolsas no baú ([JOGO-29]). */
  private readonly castles: Castles;
  /** Quando os castelos gravaram a taxa pela última vez (ms de `Date.now()`). */
  private castlesFlushedAt = 0;
  /** Quando (ms) cada castelo avisou a guilda dona do último ataque ({@link alertCastleAttack}). */
  private readonly castleAlertAt: Map<string, number> = new Map();
  /** Último horário de pagamento já repassado às zonas ({@link Zone.setCastleNextPayout}). */
  private castlesNextPayoutSent: number = Number.NaN;
  /** Contador dos ids das bolsas ({@link BagInfo.id}) enquanto o servidor está ligado. */
  private bagSeq = 0;
  /** Mercado entre jogadores ([JOGO-25]): todos os anúncios na memória, gravados no banco a cada mudança. */
  private readonly market: Market;
  /** Tickets ([SOC-10]): os que ainda aparecem ficam na memória, gravados no banco a cada mudança. */
  private readonly tickets: Tickets;
  /** Tabelas de ranking calculadas ([SOC-07]); refeitas no máximo a cada {@link RANKING_REFRESH_SECONDS} s. */
  private rankingBoards: RankingBoards | null = null;
  /** Cálculo em andamento (vários pedidos juntos esperam o mesmo). */
  private rankingBuild: Promise<RankingBoards> | null = null;
  /**
   * Amizades com jogadores fake de teste ([SOC-01]): fake não tem conta no banco, então a amizade com ele fica só na
   * memória do servidor (jogador → ids de fake), some quando o servidor reinicia e nunca vai para a conta.
   */
  private readonly fakeFriends: Map<string, Set<string>> = new Map();
  /** Usernames já conhecidos (de quem autenticou ou foi buscado no banco): nome dos amigos offline sem ir ao banco. */
  private readonly knownNames: Map<string, string> = new Map();
  private tickTimer: NodeJS.Timeout | null = null;
  /** O laço de ticks está rodando ({@link startTimers}); `false` depois de parar. */
  private ticking: boolean = false;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  /** Medição de ping e resumo de rede por jogador ([INFRA-12]). */
  private rttTimer: NodeJS.Timeout | null = null;
  private netReportTimer: NodeJS.Timeout | null = null;
  /** Atraso do laço de eventos do Node (servidor travado) e tick mais lento desde o último resumo ([INFRA-12]). */
  private readonly loopDelay: IntervalHistogram = monitorEventLoopDelay({ resolution: 10 });
  private slowestTickMs: number = 0;
  /** Ticks contados para conferir a praça da fila do Coliseu uma vez por segundo. */
  private colosseumTicks: number = 0;
  /** Versões publicadas do pacote do jogo por plataforma; versão nova → manda atualizar quem está na velha. */
  private readonly updates: UpdateWatcher;
  /** Coliseu ([JOGO-28]): fila e partidas (as arenas não ficam em {@link zones}). */
  private readonly colosseum: Colosseum;
  /** Horda ([JOGO-42]): fila e partidas (as arenas não ficam em {@link zones}). */
  private readonly horde: Horde;
  /** Ticks contados para conferir o lobby da fila da Horda uma vez por segundo. */
  private hordeTicks: number = 0;

  constructor(options: GameServerOptions) {
    this.options = {
      accounts: options.accounts,
      zones: options.zones ?? ZONE_CONFIGS,
      heartbeatIntervalMs: options.heartbeatIntervalMs ?? 10_000,
      log: options.log ?? true,
      updatesDir: options.updatesDir ?? DEFAULT_UPDATES_DIR,
      updatePollIntervalMs: options.updatePollIntervalMs ?? DEFAULT_UPDATE_POLL_MS,
      mailer: options.mailer ?? new LogMailer(),
      testPurchases: options.testPurchases ?? false,
      colosseum: options.colosseum ?? {},
      horde: options.horde ?? {},
    };
    this.passwordReset = new PasswordReset(this.options.accounts, this.options.mailer);
    this.updates = new UpdateWatcher({
      dir: this.options.updatesDir,
      pollIntervalMs: this.options.updatePollIntervalMs,
      onVersion: (platform, version): void => this.onPackPublished(platform, version),
    });
    this.castles = new Castles({
      changed: (record): void => this.zones.get(record.mapId)?.setCastleVault(record.treasury, record.bags.length),
      save: (record): void => {
        this.options.accounts.saveCastle(record).catch((error: unknown) => console.error(`[castelo] falha ao salvar ${record.mapId}:`, error));
      },
    });
    for (const config of this.options.zones) {
      const zone: Zone = new Zone(config);
      this.zones.set(config.id, zone);
      if (config.castle === undefined) continue;
      // Captura completa: o castelo muda de dono (cofre e bolsas ficam, [JOGO-29]). Taxa: um aviso por monstro morto.
      zone.onCastleCaptured = (guild): void => {
        this.castles.setOwner(config.id, guild.id);
        zone.setCastleOwner(guild.id, { tag: guild.tag, name: this.guilds.get(guild.id)?.name ?? guild.tag });
        this.log(`[castelo] ${config.id} capturado pela guilda ${guild.tag}`);
      };
      zone.onCastleAttacked = (): void => this.alertCastleAttack(config.id);
      zone.onMonsterGold = (gold): void => {
        this.castles.addTax(config.id, gold);
      };
    }
    for (const zone of this.zones.values()) {
      // Soltou a bolsa (dano, morte, saída): pode abrir o baú de novo ([JOGO-29]).
      zone.onBagDropped = (playerId): void => this.castles.release(playerId);
    }
    this.colosseum = new Colosseum(
      {
        send: (playerId, message): void => this.sendTo(playerId, message),
        participantInfo: (playerId) => this.arenaParticipant(playerId),
        enterArena: (playerId, match): void => this.enterArena(playerId, match),
        abandoned: (playerId, match, reason): void => this.onArenaAbandon(playerId, match, reason),
        finished: (match, result): void => {
          void this.settleColosseum(match, result);
        },
        banned: (playerId, untilMs): void => {
          void this.updateColosseumRecord(playerId, (record) => withBan(record, untilMs));
        },
      },
      this.options.colosseum,
    );
    this.horde = new Horde(
      {
        send: (playerId, message): void => this.sendTo(playerId, message),
        participantInfo: (playerId) => this.hordeParticipant(playerId),
        enterHorde: (playerId, match): void => this.enterHorde(playerId, match),
        finished: (match, result): void => {
          void this.settleHorde(match, result);
        },
      },
      this.options.horde,
    );
    this.friendRequests = new FriendRequests({
      send: (playerId, message): void => this.sendTo(playerId, message),
      nameOf: (playerId): string | undefined => this.online.get(playerId)?.account?.username ?? this.fakeNameOf(playerId),
      autoAnswer: (playerId): "accept" | "reject" | null => this.friendAutoAnswer(playerId),
      areFriends: (a, b): boolean => this.areFriends(a, b),
      friendCount: (playerId): number => this.friendIdsOf(playerId).length,
      befriend: (a, b): void => this.befriend(a, b),
    });
    this.market = new Market({
      save: (listing): void => {
        this.options.accounts.saveListing(listing).catch((error: unknown) => console.error(`[mercado] falha ao salvar ${listing.id}:`, error));
      },
      remove: (listingId): void => {
        this.options.accounts.deleteListing(listingId).catch((error: unknown) => console.error(`[mercado] falha ao apagar ${listingId}:`, error));
      },
    });
    this.tickets = new Tickets({
      save: (ticket): void => {
        this.options.accounts.saveTicket(ticket).catch((error: unknown) => console.error(`[tickets] falha ao salvar ${ticket.id}:`, error));
      },
    });
    this.guilds = new Guilds({
      send: (playerId, message): void => this.sendTo(playerId, message),
      nameOf: (playerId): string | undefined => this.online.get(playerId)?.account?.username ?? this.fakeNameOf(playerId),
      levelOf: (playerId): number | null => this.zoneOfPlayer(playerId)?.levelOf(playerId) ?? null,
      autoAnswer: (playerId): "accept" | "reject" | null => this.guildAutoAnswer(playerId),
      spendGold: (playerId, amount): boolean => this.zoneOfPlayer(playerId)?.spendGold(playerId, amount) ?? false,
      leftAt: (playerId): number | null => this.online.get(playerId)?.account?.guildLeftAt ?? null,
      setLeftAt: (playerId, atMs): void => {
        const session: Session | undefined = this.online.get(playerId);
        if (session?.account !== null && session?.account !== undefined) session.account = { ...session.account, guildLeftAt: atMs };
        if (this.fakeNameOf(playerId) !== undefined) return;
        this.options.accounts.saveGuildLeftAt(playerId, atMs).catch((error: unknown) => {
          console.error(`[guilda] falha ao salvar a saída de ${playerId}:`, error);
        });
      },
      save: (guild): void => {
        this.options.accounts.saveGuild(guild).catch((error: unknown) => console.error(`[guilda] falha ao salvar ${guild.id}:`, error));
      },
      remove: (guildId): void => {
        // Guilda acabou: os castelos dela ficam sem dono ([JOGO-29]).
        for (const mapId of this.castles.onGuildRemoved(guildId)) this.zones.get(mapId)?.setCastleOwner(null);
        this.options.accounts.deleteGuild(guildId).catch((error: unknown) => console.error(`[guilda] falha ao apagar ${guildId}:`, error));
      },
      onMemberGuild: (playerId, guild): void => this.zoneOfPlayer(playerId)?.setGuild(playerId, guild),
    });

    this.http = createServer((req: IncomingMessage, res: ServerResponse) => {
      void this.handleHttp(req, res);
    });
    this.wss = new WebSocketServer({ server: this.http, maxPayload: MAX_MESSAGE_BYTES });
    this.wss.on("connection", (socket: WebSocket, req: IncomingMessage) => {
      // Diagnóstico: quem abriu conexão (antes de autenticar), para ver aparelho que conecta e não entra.
      this.log(`[conexão] ${req.socket.remoteAddress ?? "?"} abriu conexão`);
      this.handleConnection(socket);
    });
  }

  /**
   * Lê as versões publicadas do jogo, começa a escutar e liga os timers de tick e heartbeat.
   * @param port porta TCP; `0` escolhe uma livre (útil em testes).
   * @returns a porta efetivamente usada.
   */
  async listen(port: number): Promise<number> {
    await this.updates.start();
    // Guildas na memória ([SOC-06]); os fakes de teste que já estão nas zonas ganham a tag deles.
    this.guilds.load(await this.options.accounts.loadGuilds());
    // Castelos ([JOGO-29]): dono guardado só vale se a guilda ainda existe; bolsas em trânsito voltam ao baú.
    const castleMaps: string[] = Array.from(this.zones.values()).filter((zone) => zone.config.castle !== undefined).map((zone) => zone.config.id);
    this.castles.load(await this.options.accounts.loadCastles(), castleMaps);
    for (const mapId of castleMaps) {
      const owner: string | null = this.castles.owner(mapId);
      if (owner !== null && this.guilds.get(owner) === undefined) this.castles.setOwner(mapId, null);
      const ownerId: string | null = this.castles.owner(mapId);
      const ownerGuild = ownerId === null ? undefined : this.guilds.get(ownerId);
      this.zones.get(mapId)?.setCastleOwner(ownerId, ownerGuild === undefined ? null : { tag: ownerGuild.tag, name: ownerGuild.name });
      const record: CastleRecord | undefined = this.castles.get(mapId);
      this.zones.get(mapId)?.setCastleVault(record?.treasury ?? 0, record?.bags.length ?? 0);
    }
    this.castles.start(Date.now());
    for (const mapId of castleMaps) this.zones.get(mapId)?.setCastleNextPayout(this.castles.nextPayoutAt());
    this.market.load(await this.options.accounts.loadListings());
    this.market.prune(Date.now());
    this.tickets.load(await this.options.accounts.loadTickets(Date.now()), Date.now());
    for (const zone of this.zones.values()) {
      for (const id of zone.fakeIds()) zone.setGuild(id, this.guilds.guildOf(id));
    }
    return new Promise((resolve, reject) => {
      this.http.once("error", reject);
      this.http.listen(port, () => {
        this.http.off("error", reject);
        this.startTimers();
        const address: string | AddressInfo | null = this.http.address();
        resolve(typeof address === "object" && address !== null ? address.port : port);
      });
    });
  }

  /** Salva a posição de quem está online, fecha as conexões e o servidor HTTP. */
  async close(): Promise<void> {
    if (this.tickTimer !== null) clearTimeout(this.tickTimer);
    this.tickTimer = null;
    this.ticking = false;
    if (this.heartbeatTimer !== null) clearInterval(this.heartbeatTimer);
    if (this.rttTimer !== null) clearInterval(this.rttTimer);
    if (this.netReportTimer !== null) clearInterval(this.netReportTimer);
    this.loopDelay.disable();
    this.updates.stop();
    this.castles.flush();
    await Promise.all(Array.from(this.sessions, (session) => this.leaveZone(session)));
    for (const session of this.sessions) session.socket.terminate();
    await new Promise<void>((resolve) => {
      this.wss.close(() => this.http.close(() => resolve()));
    });
  }

  /**
   * Comandos do admin para testar os castelos ([JOGO-29]), no chat: `/castelo ouro <mapa> <valor>` (soma ao cofre) e
   * `/castelo bolsa <mapa>` (vira o cofre numa bolsa no baú agora; o relógio de 3 h não muda). A resposta vem como aviso.
   */
  private adminCastleCommand(session: Session, text: string): void {
    const [, action = "", mapId = "", amount = ""] = text.split(/\s+/);
    const known: boolean = this.castles.get(mapId) !== undefined;
    if (action.toLowerCase() === "ouro" && known && /^\d+$/.test(amount)) {
      const total: number | null = this.castles.adminAddTreasury(mapId, Number(amount));
      if (total !== null) {
        this.sendError(session, ErrorCode.CastleDenied, say("srv.castle.gm_gold", { n: total, map: mapId }));
        return;
      }
    } else if (action.toLowerCase() === "bolsa" && known) {
      const gold: number | null = this.castles.adminPayoutNow(mapId);
      this.sendError(session, ErrorCode.CastleDenied, gold === null ? say("srv.castle.gm_empty", { map: mapId }) : say("srv.castle.gm_bag", { n: gold, map: mapId }));
      return;
    }
    this.sendError(session, ErrorCode.CastleDenied, say("srv.castle.gm_usage"));
  }

  /**
   * Comandos do admin para itens ([JOGO-41]), no chat; a resposta vem como aviso:
   * - `/give <nome> <item> [quantidade]`: põe o item (id ou nome exibido) na mochila do jogador online `nome`; quantidade só vale em empilháveis.
   * - `/upgrade <head|chest|hand|feet> <níveis> <atributo>`: melhora o item que o PRÓPRIO admin veste: soma os níveis ao nível dele e a mesma quantidade de pontos ao atributo (dano, defesa...), sem moedas nem sorteio.
   */
  private async adminItemCommand(session: Session, text: string): Promise<void> {
    const admin: Account | null = session.account;
    if (admin === null) return;
    const [command = "", ...args] = text.split(/\s+/);
    if (command.toLowerCase() === "/give") {
      const [name = "", ...rest] = args;
      const last: string = rest[rest.length - 1] ?? "";
      const withCount: boolean = rest.length > 1 && /^\d+$/.test(last);
      const itemText: string = (withCount ? rest.slice(0, -1) : rest).join(" ");
      const target: Session | undefined = [...this.online.values()].find((other) => other.account?.username.toLowerCase() === name.toLowerCase() && other.zone !== null);
      const itemId: string | null = findItemId(itemText);
      if (name === "" || itemText === "") return this.sendError(session, ErrorCode.CastleDenied, say("srv.admin.give_usage"));
      if (target?.account === undefined || target.account === null) return this.sendError(session, ErrorCode.CastleDenied, say("srv.admin.no_player", { name }));
      if (itemId === null) return this.sendError(session, ErrorCode.CastleDenied, say("srv.admin.no_item", { item: itemText }));
      const result: AdminGiveResult = adminGive(target.account.inventory, itemId, withCount ? Number(last) : 1);
      if (!result.ok) return this.sendError(session, ErrorCode.CastleDenied, say(result.reason === "bag_full" ? "srv.admin.bag_full" : "srv.admin.no_item", { name: target.account.username, item: itemText }));
      await this.adminSaveInventory(target, result.inventory);
      this.log(`[admin] ${admin.username}: /give ${target.account.username} ${itemId} x${result.count}`);
      this.sendError(session, ErrorCode.CastleDenied, say("srv.admin.give_ok", { name: target.account.username, item: itemNameOf(itemId), n: result.count }));
      return;
    }
    const slot: EquipSlot | null = parseAdminSlot(args[0] ?? "");
    const attribute: AttributeId | null = parseAdminAttribute(args[2] ?? "");
    if (slot === null || attribute === null || !/^\d+$/.test(args[1] ?? "")) return this.sendError(session, ErrorCode.CastleDenied, say("srv.admin.upgrade_usage"));
    const result: AdminUpgradeResult = adminUpgradeEquipped(admin.inventory, slot, Number(args[1]), attribute);
    if (!result.ok) {
      const key = result.reason === "slot_empty" ? "srv.admin.slot_empty" : result.reason === "invalid_levels" ? "srv.admin.upgrade_usage" : "srv.admin.bad_attribute";
      return this.sendError(session, ErrorCode.CastleDenied, say(key));
    }
    await this.adminSaveInventory(session, result.inventory);
    this.log(`[admin] ${admin.username}: /upgrade ${slot} +${args[1]} ${attribute}`);
    this.sendError(session, ErrorCode.CastleDenied, say("srv.admin.upgrade_ok", { item: itemNameOf(result.stack.itemId), level: result.stack.level ?? 0 }));
  }

  /**
   * Ajuda de digitação dos comandos do admin ([JOGO-43]): responde `admin_hint` com as partes do comando, o exemplo e as
   * sugestões da parte que está sendo digitada. Quem não é admin é ignorado (sem resposta, para não revelar que existe).
   */
  private handleAdminHint(session: Session, text: string): void {
    const account: Account | null = session.account;
    if (account === null || !account.admin || session.socket.readyState !== WebSocket.OPEN) return;
    const players: string[] = [...this.online.values()].filter((other) => other.zone !== null && other.account !== null).map((other) => other.account?.username ?? "");
    const maps: string[] = WORLD_MAPS.filter((map) => this.castles.get(map.id) !== undefined).map((map) => map.id);
    const hint: AdminHint | null = adminHint(text, { players, maps });
    if (hint !== null) session.socket.send(encodeServerMessage({ type: ServerMessageType.AdminHint, data: hint }));
  }

  /** Grava o inventário que o admin mexeu, refaz o equipamento na zona e manda o inventário novo ao dono da sessão. */
  private async adminSaveInventory(session: Session, inventory: Account["inventory"]): Promise<void> {
    const account: Account | null = session.account;
    if (account === null) return;
    session.account = { ...account, inventory };
    session.zone?.setLoadout(account.playerId, basicAttackOf(inventory), equippedAbilities(inventory), lookOf(inventory), bonusHpOf(inventory), attributeEffectsOf(inventory), lookLevelsOf(inventory));
    try {
      await this.options.accounts.saveInventory(account.playerId, inventory);
    } catch (error: unknown) {
      console.error(`[${session.connectionId}] falha ao salvar inventário (admin) de ${account.username}:`, error);
    }
    this.sendInventory(session);
  }

  /**
   * Atacam os cavaleiros do castelo de `mapId` ([JOGO-29]): avisa os membros ONLINE da guilda dona, em qualquer zona
   * (`bag_notice` `attacked`, frase `srv.castle.under_attack`). No máximo um aviso por castelo a cada
   * {@link CASTLE_ALERT_COOLDOWN_MS} (provisório), para não encher a tela durante a luta.
   */
  private alertCastleAttack(mapId: string): void {
    const now: number = Date.now();
    if (now - (this.castleAlertAt.get(mapId) ?? Number.NEGATIVE_INFINITY) < CASTLE_ALERT_COOLDOWN_MS) return;
    const ownerId: string | null = this.castles.owner(mapId);
    const guild: GuildRecord | undefined = ownerId === null ? undefined : this.guilds.get(ownerId);
    if (guild === undefined) return;
    this.castleAlertAt.set(mapId, now);
    const name: string = WORLD_MAPS.find((map) => map.id === mapId)?.name ?? mapId;
    const text = say("srv.castle.under_attack", { map: mapId }, { map: name });
    for (const member of guild.members) this.sendTo(member.id, { type: ServerMessageType.BagNotice, data: { kind: "attacked", ...text } });
    this.log(`[castelo] ${mapId}: atacado, guilda ${guild.tag} avisada`);
  }

  /** Relógio dos castelos: bolsa de 3 em 3 h e gravação em lote da taxa ([JOGO-29]). Roda a cada tick (barato). */
  private tickCastles(nowMs: number): void {
    const paid: string[] = this.castles.tick(nowMs);
    for (const mapId of paid) this.log(`[castelo] ${mapId}: nova bolsa no baú (${this.castles.chestBags(mapId).length} no total)`);
    const nextAt: number = this.castles.nextPayoutAt();
    if (nextAt !== this.castlesNextPayoutSent) {
      this.castlesNextPayoutSent = nextAt;
      for (const zone of this.zones.values()) if (zone.config.castle !== undefined) zone.setCastleNextPayout(nextAt);
    }
    if (nowMs - this.castlesFlushedAt >= CASTLE_SAVE_EVERY_MS) {
      this.castlesFlushedAt = nowMs;
      this.castles.flush();
    }
  }

  /**
   * `playerId` abre o baú do castelo do mapa em que está e leva a bolsa mais antiga ([JOGO-29]). Só a guilda dona, a até
   * {@link CASTLE_CHEST_RANGE} m do baú, uma bolsa por vez. A bolsa levada vira estado do jogador na etapa 5; aqui só sai
   * do baú (e fica gravada "em trânsito"). Devolve o valor ou o motivo da recusa.
   */
  takeCastleBag(playerId: string): TakeBagResult | { readonly ok: false; readonly reason: "no_castle" | "far" } {
    const zone: Zone | undefined = this.zoneOfPlayer(playerId);
    const chest = zone?.config.castle?.chest;
    const position = zone?.positionOf(playerId);
    if (zone === undefined || chest === undefined || position === undefined) return { ok: false, reason: "no_castle" };
    if (Math.hypot(position.x - chest.x, position.z - chest.z) > CASTLE_CHEST_RANGE) return { ok: false, reason: "far" };
    if (zone.carriedBag(playerId) !== null) return { ok: false, reason: "busy" };
    const taken: TakeBagResult = this.castles.takeBag(zone.config.id, playerId, this.guilds.guildOf(playerId)?.id ?? null);
    if (!taken.ok) return taken;
    // A bolsa vai para as costas dele; se não der (morreu no mesmo instante), volta ao baú.
    if (!zone.giveBag(playerId, { id: `bag_${++this.bagSeq}`, mapId: zone.config.id, gold: taken.gold })) {
      this.castles.restore(zone.config.id, taken.gold);
      this.castles.release(playerId);
      return { ok: false, reason: "busy" };
    }
    return taken;
  }

  /** Dono, cofre e bolsas do castelo de `mapId` (testes e diagnóstico). */
  castleRecord(mapId: string): CastleRecord | undefined {
    return this.castles.get(mapId);
  }

  /** Zona pelo id (usado nos testes e diagnóstico). */
  getZone(id: string): Zone | undefined {
    return this.zones.get(id);
  }

  private startTimers(): void {
    // Relógio de jogo com passo fixo: o tick N acontece em início + N × 50 ms, e um atraso é compensado no próximo.
    // `setInterval` atrasa um pouco a cada volta (medido: 19,86 Hz em vez de 20): o cliente manda 20 comandos por
    // segundo, então a fila do servidor crescia andando e cada comando a mais era +50 ms de atraso ([INFRA-09]).
    const tickMs: number = 1000 / TICK_RATE_HZ;
    let nextAt: number = performance.now() + tickMs;
    this.ticking = true;
    const loop = (): void => {
      if (!this.ticking) return;
      let now: number = performance.now();
      // Ficou muito para trás (servidor travou, computador dormiu): retoma do agora, sem rodar uma rajada de ticks.
      if (now - nextAt > MAX_TICK_CATCHUP * tickMs) nextAt = now;
      let ran: number = 0;
      while (now >= nextAt && ran < MAX_TICK_CATCHUP) {
        const started: number = performance.now();
        for (const zone of this.zones.values()) zone.tick();
        // Coliseu ([JOGO-28]): aceites vencidos, partidas novas, ticks das arenas; uma vez por segundo, a praça da fila.
        this.colosseum.tick(Date.now());
        this.colosseumTicks++;
        if (this.colosseumTicks % TICK_RATE_HZ === 0) this.checkColosseumSquare();
        // Horda ([JOGO-42]): aceites vencidos, partidas novas, ticks das arenas; uma vez por segundo, o lobby da fila.
        this.horde.tick(Date.now());
        this.hordeTicks++;
        if (this.hordeTicks % TICK_RATE_HZ === 0) this.checkHordeLobby();
        this.slowestTickMs = Math.max(this.slowestTickMs, performance.now() - started);
        this.friendRequests.expire(Date.now());
        this.guilds.expire(Date.now());
        this.tickCastles(Date.now());
        nextAt += tickMs;
        ran++;
        now = performance.now();
      }
      this.tickTimer = setTimeout(loop, Math.max(0, nextAt - performance.now()));
    };
    this.tickTimer = setTimeout(loop, tickMs);

    // Celular perde rede sem fechar o socket: sem heartbeat, o jogador ficaria "fantasma" na zona.
    this.heartbeatTimer = setInterval(() => {
      for (const session of this.sessions) {
        if (!session.alive) {
          session.dropReason = `heartbeat: sem resposta ao ping em ${this.options.heartbeatIntervalMs / 1000} s`;
          session.socket.close(CloseCode.Timeout, "heartbeat timeout");
          session.socket.terminate();
          continue;
        }
        session.alive = false;
        session.socket.ping();
      }
    }, this.options.heartbeatIntervalMs);

    // Diagnóstico de rede ([INFRA-12]): ping com a hora dentro (o pong devolve) e, a cada 10 s, um resumo por jogador.
    this.rttTimer = setInterval(() => {
      const stamp: Buffer = Buffer.alloc(8);
      stamp.writeDoubleBE(performance.now());
      for (const session of this.sessions) {
        if (session.zone !== null && session.socket.readyState === WebSocket.OPEN) session.socket.ping(stamp);
      }
    }, RTT_PROBE_MS);
    this.rttTimer.unref();
    this.loopDelay.enable();
    this.netReportTimer = setInterval(() => this.logNetReport(), NET_REPORT_MS);
    this.netReportTimer.unref();
  }

  /**
   * Uma linha por jogador na zona: ping médio/pior, passos que chegaram, maior buraco entre eles, buracos de mais de
   * 100 ms, ticks com rajada (2+ passos juntos), maior fila e passos jogados fora ([INFRA-12]).
   */
  private logNetReport(): void {
    // O próprio servidor: se isto é baixo enquanto o ping sobe, quem trava é a rede/aparelho, não o servidor.
    const loopMaxMs: number = this.loopDelay.max / 1e6;
    const anyoneInZone: boolean = Array.from(this.sessions).some((session) => session.zone !== null);
    if (anyoneInZone) {
      this.log(`[servidor] pior atraso do laço ${loopMaxMs.toFixed(0)} ms · tick mais lento ${this.slowestTickMs.toFixed(1)} ms`);
    }
    this.loopDelay.reset();
    this.slowestTickMs = 0;
    for (const session of this.sessions) {
      if (session.zone === null || session.account === null) continue;
      const net: NetStats | undefined = session.zone.takeNetStats(session.account.playerId);
      const rtt: number[] = session.rttSamples.splice(0);
      if (net === undefined || (net.arrivals === 0 && rtt.length === 0)) continue;
      const avg: number = rtt.length > 0 ? rtt.reduce((a, b) => a + b, 0) / rtt.length : -1;
      const worst: number = rtt.length > 0 ? Math.max(...rtt) : -1;
      this.log(
        `[rede] ${session.account.username}: ping ${avg.toFixed(0)} ms (pior ${worst.toFixed(0)}) · ${net.arrivals} passos, ` +
          `maior buraco ${net.maxGapMs.toFixed(0)} ms, ${net.gapsOver100} buracos >100 ms, ${net.bursts} rajadas, ` +
          `fila máx ${net.maxQueue}, ${net.dropped} jogados fora`,
      );
    }
  }

  /**
   * `GET /health`: 200 "ok" se o banco responde; 503 "db down" se não.
   * `GET /updates/<plataforma>/<arquivo>`: arquivos do atualizador (ver `src/http/updates.ts`).
   */
  private async handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url: string = req.url ?? "";
    if (req.method === "GET" && url.startsWith(UPDATES_ROUTE)) {
      const relativePath: string = url.slice(UPDATES_ROUTE.length).split("?")[0] ?? "";
      // Diagnóstico ([INFRA-08]): qual aparelho pediu o manifesto/pacote (atualização que não termina).
      await serveUpdateFile(relativePath, this.options.updatesDir, res);
      this.log(`[update] ${req.socket.remoteAddress ?? "?"} ${relativePath}: ${res.statusCode}`);
      return;
    }
    if (req.method === "GET" && url === "/health") {
      const healthy: boolean = await this.options.accounts.isHealthy();
      res.writeHead(healthy ? 200 : 503, { "content-type": "text/plain" }).end(healthy ? "ok" : "db down");
      return;
    }
    res.writeHead(404).end();
  }

  private handleConnection(socket: WebSocket): void {
    const session: Session = {
      connectionId: randomBytes(4).toString("hex"),
      socket,
      account: null,
      sessionToken: null,
      authenticating: false,
      authFailures: 0,
      zone: null,
      alive: true,
      openedAt: Date.now(),
      dropReason: null,
      client: null,
      rttSamples: [],
      closing: false,
      arena: null,
      horde: null,
      purchasePending: false,
    };
    this.sessions.add(session);

    socket.on("pong", (data: Buffer) => {
      session.alive = true;
      // Pong do medidor de ping (traz a hora em que o ping saiu); o do heartbeat vem vazio.
      if (data.length === 8) session.rttSamples.push(performance.now() - data.readDoubleBE(0));
    });
    socket.on("message", (data: RawData, isBinary: boolean) => {
      const message: ClientMessage | null = isBinary ? null : parseClientMessage(data.toString());
      if (message === null) {
        this.sendError(session, ErrorCode.BadMessage, say("srv.bad_message"));
        return;
      }
      this.handleMessage(session, message);
    });
    socket.on("close", (code: number) => {
      this.sessions.delete(session);
      const account: Account | null = session.account;
      if (account !== null && this.online.get(account.playerId) === session) {
        // Saiu do servidor: os pedidos de amizade pendentes somem e os amigos online o veem offline ([SOC-04]).
        this.online.delete(account.playerId);
        this.chatLimiter.forgetSpam(account.playerId);
        this.friendRequests.removePlayer(account.playerId);
        this.refreshFriendsOf(account.friends);
        // Convites de guilda somem e os guildeiros online o veem offline ([SOC-06]).
        this.guilds.removePlayer(account.playerId);
        this.guilds.refreshMember(account.playerId);
        // Coliseu ([JOGO-28]): sai da fila; na partida a entidade fica e corre o prazo de volta.
        this.colosseum.disconnect(account.playerId, Date.now());
        // Horda ([JOGO-42]): sai da fila; na partida o corpo fica parado na arena, sem prazo para voltar.
        this.horde.disconnect(account.playerId);
      }
      // A arena (Coliseu ou Horda) não é salva como posição: o corpo fica lá e a posição do lobby continua a da conta.
      if (session.arena !== null || session.horde !== null) {
        session.arena = null;
        session.horde = null;
        session.zone = null;
      }
      const zoneId: string | undefined = session.zone?.config.id;
      void this.leaveZone(session).then(() => {
        if (zoneId !== undefined && account !== null) {
          // Diagnóstico de queda: quanto durou e se foi o servidor que derrubou (heartbeat/erro) ou a rede/o cliente.
          const seconds: string = ((Date.now() - session.openedAt) / 1000).toFixed(1);
          const why: string = session.dropReason ?? (code === 1006 ? "caiu sem aviso (rede ou app)" : "fechou");
          this.log(
            `[${zoneId}] ${account.username} saiu (code ${code}, ${why}, conectado ${seconds} s, ${this.zones.get(zoneId)?.size ?? 0} online)`,
          );
        }
      });
    });
    socket.on("error", (error: Error) => {
      // O "close" vem logo depois; registrar o handler evita que o erro derrube o processo.
      session.dropReason = `erro do socket: ${error.message}`;
    });
  }

  private handleMessage(session: Session, message: ClientMessage): void {
    if (session.closing) return;
    // Dentro da arena nada da conta muda ([JOGO-28]).
    if (session.arena !== null && BLOCKED_IN_ARENA.has(message.type)) {
      this.sendError(session, ErrorCode.InColosseum, say("srv.in_colosseum"));
      return;
    }
    // Dentro da Horda só o que a lista libera ([JOGO-42]).
    if (session.horde !== null && BLOCKED_IN_HORDE.has(message.type)) {
      this.sendError(session, ErrorCode.InHorde, say("srv.in_horde"));
      return;
    }
    // Compra da Loja premium em andamento ([JOGO-27]): outra compra, equipar e o Guarda-roupa esperam a resposta.
    if (session.purchasePending && PURCHASE_LOCKED.has(message.type)) {
      this.sendError(session, ErrorCode.PurchasePending, say("srv.purchase_pending"));
      return;
    }
    // "Em combate" ([JOGO-33]): a regra é da zona (dano dado/levado nos últimos COMBAT_SECONDS).
    if (session.zone !== null && session.account !== null && session.zone.inCombat(session.account.playerId)) {
      const acceptingTrade: boolean = message.type === ClientMessageType.TradeAnswer && message.data.accept;
      if (acceptingTrade || BLOCKED_IN_COMBAT.has(message.type)) {
        this.sendError(session, ErrorCode.InCombat, say("srv.in_combat"));
        return;
      }
    }
    switch (message.type) {
      case ClientMessageType.Register:
        void this.handleRegister(session, message.data);
        return;
      case ClientMessageType.Login:
        void this.handleLogin(session, message.data);
        return;
      case ClientMessageType.Resume:
        void this.handleResume(session, message.data);
        return;
      case ClientMessageType.Logout:
        void this.handleLogout(session);
        return;
      case ClientMessageType.PasswordResetRequest:
        void this.handleResetRequest(session, message.data);
        return;
      case ClientMessageType.PasswordResetConfirm:
        void this.handleResetConfirm(session, message.data);
        return;
      case ClientMessageType.KeepAlive:
        // Só mantém o Wi-Fi do celular acordado ([INFRA-12]); nada a fazer.
        return;
      case ClientMessageType.ChooseBody:
        void this.handleChooseBody(session, message.data.body, message.data.weapon);
        return;
      case ClientMessageType.Join:
        void this.handleJoin(session, message.data);
        return;
      case ClientMessageType.Input:
        if (session.zone !== null && session.account !== null) session.zone.queueInput(session.account.playerId, message.data);
        return;
      case ClientMessageType.Equip:
        void this.changeInventory(session, (inventory) => equip(inventory, message.data.uid));
        return;
      case ClientMessageType.Unequip:
        void this.changeInventory(session, (inventory) => unequip(inventory, GameServer.slotOf(message.data.slot), message.data.index));
        return;
      case ClientMessageType.Upgrade:
        void this.handleUpgrade(session, message.data.uid, message.data.attribute, message.data.stone);
        return;
      case ClientMessageType.TutorialAck:
        this.handleTutorialAck(session, message.data.step);
        return;
      case ClientMessageType.Recall:
        this.handleRecall(session);
        return;
      case ClientMessageType.CastleCapture:
      case ClientMessageType.CastleCaptureCancel:
      case ClientMessageType.CastleTakeBag:
      case ClientMessageType.BagPickup:
      case ClientMessageType.BagPickupCancel:
        this.handleCastleMessage(session, message.type);
        return;
      case ClientMessageType.Respawn:
        if (session.zone !== null && session.account !== null) session.zone.requestRespawn(session.account.playerId);
        return;
      case ClientMessageType.Fuse:
        void this.handleFuse(session, message.data.targetUid, message.data.materialUids);
        return;
      case ClientMessageType.ChestOpen:
        this.handleChestOpen(session, message.data.chestId);
        return;
      case ClientMessageType.ChestTake:
        void this.handleChestTake(session, message.data.chestId, message.data.lootId);
        return;
      case ClientMessageType.ChestTakeAll:
        void this.handleChestTakeAll(session, message.data.chestId);
        return;
      case ClientMessageType.BagSort:
        void this.changeInventory(session, (inventory) => ({ ok: true, inventory: sortBag(inventory) }));
        return;
      case ClientMessageType.BagMove:
        void this.changeInventory(session, (inventory) => moveInBag(inventory, message.data.from, message.data.to));
        return;
      case ClientMessageType.BagSplit:
        void this.changeInventory(session, (inventory) => splitStack(inventory, message.data.uid, message.data.amount));
        return;
      case ClientMessageType.ShopOpen:
        this.sendShop(session);
        return;
      case ClientMessageType.PremiumOpen:
        this.sendPremium(session);
        return;
      case ClientMessageType.PremiumBuy:
        void this.handlePremiumBuy(session, message.data.productId, message.data.expectedPrice);
        return;
      case ClientMessageType.PremiumRename:
        void this.handlePremiumRename(session, message.data.username, message.data.expectedPrice);
        return;
      case ClientMessageType.WardrobeSet:
        void this.handleWardrobeSet(session, message.data);
        return;
      case ClientMessageType.PremiumPack:
        void this.handlePremiumPack(session, message.data.packId);
        return;
      case ClientMessageType.PremiumHistory:
        this.sendPremiumHistory(session);
        return;
      case ClientMessageType.ShopBuy:
        void this.handleShop(session, "buy", message.data.itemId);
        return;
      case ClientMessageType.GatherStart:
        this.handleGatherStart(session, message.data.nodeId);
        return;
      case ClientMessageType.Craft:
        void this.handleCraft(session, message.data.recipe, message.data.times);
        return;
      case ClientMessageType.ConsumableSet:
        void this.changeInventory(session, (inventory) => setConsumable(inventory, message.data.card, message.data.itemId));
        return;
      case ClientMessageType.ConsumableUse:
        void this.handleConsumableUse(session, message.data.card);
        return;
      case ClientMessageType.ShopSell:
        void this.handleShop(session, "sell", message.data.uid);
        return;
      case ClientMessageType.StoragePut:
        void this.handleStorage(session, "put", message.data.uid);
        return;
      case ClientMessageType.StorageTake:
        void this.handleStorage(session, "take", message.data.uid);
        return;
      case ClientMessageType.MarketList:
        this.sendMarketPage(session, message.data.query, message.data.slot, message.data.sort, message.data.page);
        return;
      case ClientMessageType.MarketMine:
        this.sendMarketMine(session);
        return;
      case ClientMessageType.TicketCreate:
        this.handleTicketCreate(session, message.data);
        return;
      case ClientMessageType.TicketList:
        this.sendTicketList(session);
        return;
      case ClientMessageType.TicketStaffList:
        void this.sendTicketStaffList(session);
        return;
      case ClientMessageType.TicketProgress:
        this.handleTicketStaff(session, message.data.ticketId, null);
        return;
      case ClientMessageType.TicketClose:
        this.handleTicketStaff(session, message.data.ticketId, message.data.reply);
        return;
      case ClientMessageType.MarketSell:
        void this.handleMarketSell(session, message.data.uid, message.data.price);
        return;
      case ClientMessageType.MarketBuy:
        void this.handleMarketBuy(session, message.data.listingId);
        return;
      case ClientMessageType.MarketCancel:
        void this.handleMarketCancel(session, message.data.listingId);
        return;
      case ClientMessageType.ChatSend:
        this.handleChat(session, message.data);
        return;
      case ClientMessageType.AdminHint:
        this.handleAdminHint(session, message.data.text);
        return;
      case ClientMessageType.StorageBuyTab:
        void this.handleStorage(session, "buyTab", "");
        return;
      case ClientMessageType.ItemDestroy:
        // Item numa troca aberta: changeInventory avisa a troca (tradeBelongingsChanged), que tira ele da oferta.
        void this.changeInventory(session, (inventory) => destroyItem(inventory, message.data.uid));
        return;
      case ClientMessageType.Cast: {
        if (session.zone === null || session.account === null) {
          this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
          return;
        }
        const result: CastResult = session.zone.castAbility(session.account.playerId, message.data);
        if (!result.ok) this.sendError(session, GameServer.CAST_ERRORS[result.reason], result.text);
        else this.tutorialCast(session, message.data.abilityId);
        return;
      }
      case ClientMessageType.Inspect: {
        // Atributos de um jogador da mesma zona ([SOC-02]); o snapshot não leva isso.
        if (session.zone === null || session.account === null) {
          this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
          return;
        }
        const attributes: AttributesView | undefined = session.zone.attributes(message.data.playerId);
        if (attributes === undefined) {
          this.sendError(session, ErrorCode.PlayerNotFound, say("srv.player_gone"));
          return;
        }
        // Perfil fechado para quem pediu ([SOC-08]): só quem é, sem os atributos.
        const data: AttributesData = this.canSeeProfile(session.account.playerId, attributes.id)
          ? attributes
          : { id: attributes.id, name: attributes.name, level: attributes.level, hidden: true };
        if (session.socket.readyState === WebSocket.OPEN) {
          session.socket.send(encodeServerMessage({ type: ServerMessageType.Attributes, data }));
        }
        return;
      }
      // Grupo ([SOC-03]): as regras ficam na zona (src/zones/groups.ts); aqui só repassa e devolve a recusa.
      case ClientMessageType.GroupInvite:
        this.groupRequest(session, (zone, id) => zone.inviteToGroup(id, message.data.playerId));
        return;
      case ClientMessageType.GroupAnswer:
        this.groupRequest(session, (zone, id) => zone.answerGroupInvite(id, message.data.fromId, message.data.accept));
        return;
      case ClientMessageType.GroupKick:
        this.groupRequest(session, (zone, id) => zone.kickFromGroup(id, message.data.playerId));
        return;
      case ClientMessageType.GroupLeave:
        this.groupRequest(session, (zone, id) => zone.leaveGroup(id));
        return;
      // Troca ([SOC-05]): as regras ficam na zona (src/zones/trades.ts); aqui só repassa e devolve a recusa.
      case ClientMessageType.TradeRequest:
        this.tradeRequest(session, (zone, id) => zone.requestTrade(id, message.data.playerId));
        return;
      case ClientMessageType.TradeAnswer:
        this.tradeRequest(session, (zone, id) => zone.answerTrade(id, message.data.fromId, message.data.accept));
        return;
      case ClientMessageType.TradeOffer:
        this.tradeRequest(session, (zone, id) => zone.offerTrade(id, message.data.uids, message.data.gold));
        return;
      case ClientMessageType.TradeConfirm:
        this.tradeRequest(session, (zone, id) => zone.confirmTrade(id));
        return;
      case ClientMessageType.TradeCancel:
        this.tradeRequest(session, (zone, id) => zone.cancelTrade(id));
        return;
      // Amizade ([SOC-04]): pedidos em src/social/friends.ts; a amizade em si fica na conta.
      case ClientMessageType.FriendRequest:
        this.friendRequest(session, (id) => this.friendRequests.request(id, message.data.playerId, Date.now()));
        return;
      case ClientMessageType.FriendAnswer:
        this.friendRequest(session, (id) => this.friendRequests.answer(id, message.data.fromId, message.data.accept));
        return;
      case ClientMessageType.FriendRemove:
        this.removeFriend(session, message.data.playerId);
        return;
      case ClientMessageType.SocialSettings:
        void this.changeSocialSettings(session, message.data);
        return;
      // Guilda ([SOC-06]): regras em src/social/guilds.ts; aqui só repassa e devolve a recusa.
      case ClientMessageType.GuildCreate:
        this.guildRequest(session, (id) => this.guilds.create(id, message.data.name, message.data.tag, message.data.description, Date.now()));
        return;
      case ClientMessageType.GuildInvite:
        this.guildRequest(session, (id) => this.guilds.invite(id, message.data.playerId, Date.now()));
        return;
      case ClientMessageType.GuildAnswer:
        this.guildRequest(session, (id) => this.guilds.answer(id, message.data.fromId, message.data.accept, Date.now()));
        return;
      case ClientMessageType.GuildLeave:
        this.guildRequest(session, (id) => this.guilds.leave(id, Date.now()));
        return;
      case ClientMessageType.GuildKick:
        this.guildRequest(session, (id) => this.guilds.kick(id, message.data.playerId));
        return;
      case ClientMessageType.GuildRole:
        this.guildRequest(session, (id) => this.guilds.setRole(id, message.data.playerId, message.data.role));
        return;
      case ClientMessageType.GuildList:
        if (session.account !== null) this.sendTo(session.account.playerId, { type: ServerMessageType.GuildList, data: { query: message.data.query, guilds: this.guilds.list(message.data.query) } });
        return;
      case ClientMessageType.GuildInfo:
        void this.sendGuildInfo(session, message.data.guildId);
        return;
      case ClientMessageType.GuildRequest:
        this.guildRequest(session, (id) => this.guilds.request(id, message.data.guildId, Date.now()));
        return;
      case ClientMessageType.GuildRequestAnswer:
        this.guildRequest(session, (id) => this.guilds.answerRequest(id, message.data.playerId, message.data.accept, Date.now()));
        return;
      case ClientMessageType.GuildDescription:
        this.guildRequest(session, (id) => this.guilds.setDescription(id, message.data.description));
        return;
      case ClientMessageType.RankingRequest:
        void this.sendRanking(session, message.data.category, message.data.period);
        return;
      // Horda ([JOGO-42]): regras em src/horde/; aqui só confere a sessão e devolve a recusa.
      case ClientMessageType.HordeOpen:
        this.sendHordeInfo(session);
        return;
      case ClientMessageType.HordeQueue:
        this.handleHordeQueue(session);
        return;
      case ClientMessageType.HordeLeave:
        if (session.account !== null) this.horde.leaveQueue(session.account.playerId);
        this.sendHordeInfo(session);
        return;
      case ClientMessageType.HordeAccept:
        if (session.account === null || !this.horde.accept(session.account.playerId)) {
          this.sendError(session, ErrorCode.HordeNotPending, say("srv.horde.not_pending"));
        }
        return;
      case ClientMessageType.HordeDecline:
        if (session.account === null || !this.horde.decline(session.account.playerId)) {
          this.sendError(session, ErrorCode.HordeNotPending, say("srv.horde.not_pending"));
        }
        this.sendHordeInfo(session);
        return;
      case ClientMessageType.HordeReady:
        // A arena abriu no cliente: quando todos mandam, começa a contagem 5-4-3-2-1.
        if (session.account !== null) this.horde.ready(session.account.playerId);
        return;
      case ClientMessageType.HordeVote:
        if (session.account === null || !this.horde.vote(session.account.playerId, message.data.choice)) {
          this.sendError(session, ErrorCode.HordeNotPending, say("srv.horde.not_pending"));
        }
        return;
      case ClientMessageType.HordeBagOpen:
        void this.handleHordeBagOpen(session, message.data.uid);
        return;
      // Coliseu ([JOGO-28]): regras em src/arena/; aqui só confere a sessão e devolve a recusa.
      case ClientMessageType.ColosseumOpen:
        this.sendColosseumInfo(session);
        return;
      case ClientMessageType.ColosseumQueue:
        this.handleColosseumQueue(session, message.data.mode);
        return;
      case ClientMessageType.ColosseumLeave:
        if (session.account !== null) this.colosseum.leaveQueue(session.account.playerId, Date.now());
        this.sendColosseumInfo(session);
        return;
      case ClientMessageType.ColosseumAccept:
        if (session.account === null || !this.colosseum.accept(session.account.playerId)) {
          this.sendError(session, ErrorCode.ColosseumNotPending, say("srv.colosseum.not_pending"));
        }
        return;
      case ClientMessageType.ColosseumDecline:
        if (session.account === null || !this.colosseum.decline(session.account.playerId, Date.now())) {
          this.sendError(session, ErrorCode.ColosseumNotPending, say("srv.colosseum.not_pending"));
        }
        this.sendColosseumInfo(session);
        return;
      case ClientMessageType.ColosseumReady:
        // A arena abriu no cliente: quando todos mandam, começa a contagem 3-2-1 ([JOGO-28]).
        if (session.account !== null) session.arena?.markReady(session.account.playerId);
        return;
      case ClientMessageType.ColosseumLeaveMatch:
        if (session.account === null || !this.colosseum.leaveMatch(session.account.playerId, "left")) {
          this.sendError(session, ErrorCode.ColosseumNotInPrep, say("srv.colosseum.not_in_match"));
        }
        return;
    }
  }

  /**
   * Manda a tabela [category]/[period] ([SOC-07]): top 100 + a linha de quem pediu (ou da guilda dele). As tabelas
   * vêm do cache ({@link rankingBoards}), refeito a partir do banco quando passa de {@link RANKING_REFRESH_SECONDS} s.
   */
  private async sendRanking(session: Session, category: RankingCategory, period: RankingPeriod): Promise<void> {
    const account: Account | null = session.account;
    if (account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first"));
      return;
    }
    let boards: RankingBoards;
    try {
      boards = await this.currentRankings();
    } catch (error: unknown) {
      console.error("[ranking] falha ao calcular:", error);
      this.sendError(session, ErrorCode.BadMessage, say("srv.ranking_unavailable"));
      return;
    }
    const guildCategory: boolean = category === "guild_monsters" || category === "guild_pvp";
    const ownId: string | null = guildCategory ? (this.guilds.guildOf(account.playerId)?.id ?? null) : account.playerId;
    const me: RankRow | null = ownId === null ? null : boards.rowOf(category, period, ownId);
    const now: number = Date.now();
    this.sendTo(account.playerId, {
      type: ServerMessageType.Ranking,
      data: {
        category,
        period,
        rows: boards.top(category, period),
        me,
        resetsIn: secondsUntilReset(period, now),
        age: Math.max(0, Math.round((now - boards.builtAtMs) / 1000)),
      },
    });
  }

  /** Ficha de uma guilda (Procurar guilda, [SOC-06]) com os totais globais do ranking ([SOC-07]). */
  private async sendGuildInfo(session: Session, guildId: string): Promise<void> {
    const account: Account | null = session.account;
    if (account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first"));
      return;
    }
    let totals: { monsterXp: number; kills: number } = { monsterXp: 0, kills: 0 };
    try {
      const boards: RankingBoards = await this.currentRankings();
      totals = {
        monsterXp: boards.rowOf("guild_monsters", "global", guildId)?.value ?? 0,
        kills: boards.rowOf("guild_pvp", "global", guildId)?.value ?? 0,
      };
    } catch (error: unknown) {
      console.error("[guilda] falha ao calcular os totais:", error);
    }
    const info: GuildInfoView | undefined = this.guilds.info(guildId, account.playerId, totals, Date.now());
    if (info === undefined) {
      this.sendError(session, ErrorCode.GuildInviteNotFound, say("srv.guild.gone"));
      return;
    }
    this.sendTo(account.playerId, { type: ServerMessageType.GuildInfo, data: info });
  }

  /** As tabelas atuais: o cache se tem menos de {@link RANKING_REFRESH_SECONDS} s, senão recalcula (uma vez só). */
  private currentRankings(): Promise<RankingBoards> {
    const cached: RankingBoards | null = this.rankingBoards;
    if (cached !== null && Date.now() - cached.builtAtMs < RANKING_REFRESH_SECONDS * 1000) return Promise.resolve(cached);
    if (this.rankingBuild !== null) return this.rankingBuild;
    this.rankingBuild = Promise.all([this.options.accounts.rankingSources(), this.options.accounts.loadHordeRuns()])
      .then(([sources, hordeRuns]) => {
        const guilds = this.guilds.all().map((g) => ({ id: g.id, name: `[${g.tag}] ${g.name}`, memberIds: g.members.map((m) => m.id) }));
        const now: number = Date.now();
        const hordeRows: Map<RankingPeriod, RankRow[]> = new Map(RANKING_PERIODS.map((period) => [period, hordeRankRows(hordeRuns, period, now)]));
        const boards: RankingBoards = new RankingBoards(sources, guilds, now, hordeRows);
        this.rankingBoards = boards;
        return boards;
      })
      .finally(() => {
        this.rankingBuild = null;
      });
    return this.rankingBuild;
  }

  /** Pedido de guilda de quem está autenticado; recusado vira `error` só para ele ([SOC-06]). */
  private guildRequest(session: Session, request: (playerId: string) => GuildResult): void {
    if (session.account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first"));
      return;
    }
    const result: GuildResult = request(session.account.playerId);
    if (!result.ok) this.sendError(session, GameServer.GUILD_ERRORS[result.reason], result.text);
  }

  /** Código do protocolo para cada recusa de guilda. */
  private static readonly GUILD_ERRORS: Readonly<Record<GuildFailure, ErrorCode>> = {
    invalid_guild: ErrorCode.InvalidGuild,
    guild_name_taken: ErrorCode.GuildNameTaken,
    guild_tag_taken: ErrorCode.GuildTagTaken,
    already_in_guild: ErrorCode.AlreadyInGuild,
    not_in_guild: ErrorCode.NotInGuild,
    guild_no_permission: ErrorCode.GuildNoPermission,
    guild_full: ErrorCode.GuildFull,
    guild_invite_not_found: ErrorCode.GuildInviteNotFound,
    guild_cooldown: ErrorCode.GuildCooldown,
    not_enough_gold: ErrorCode.NotEnoughGold,
    player_not_found: ErrorCode.PlayerNotFound,
    invalid_invite: ErrorCode.InvalidInvite,
  };

  /** A zona em que o jogador (ou fake de teste) está agora, ou `undefined`. */
  private zoneOfPlayer(playerId: string): Zone | undefined {
    const session: Session | undefined = this.online.get(playerId);
    // Na arena o progresso é de mentira ([JOGO-28]): moedas e nível vêm da conta, não da zona.
    if (session?.arena !== null && session?.arena !== undefined) return undefined;
    // Na Horda ([JOGO-42]) também: a zona da partida não grava nada na conta (moedas e nível vêm da sessão).
    if (session?.horde !== null && session?.horde !== undefined) return undefined;
    const zone: Zone | null | undefined = session?.zone;
    if (zone !== null && zone !== undefined) return zone;
    for (const candidate of this.zones.values()) if (candidate.fakeName(playerId) !== undefined) return candidate;
    return undefined;
  }

  /** Resposta automática a convite de guilda: a do fake de teste, `reject` para quem oculta convites, senão `null`. */
  private guildAutoAnswer(playerId: string): "accept" | "reject" | null {
    for (const zone of this.zones.values()) {
      const auto: "accept" | "reject" | null = zone.autoReplyOf(playerId);
      if (auto !== null) return auto;
    }
    return this.online.get(playerId)?.account?.social.guildInvites === "hide" ? "reject" : null;
  }

  /** Pedido/resposta de amizade de quem está autenticado; recusado vira `error` só para ele ([SOC-04]). */
  private friendRequest(session: Session, request: (playerId: string) => FriendResult): void {
    if (session.account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first"));
      return;
    }
    const result: FriendResult = request(session.account.playerId);
    if (!result.ok) this.sendError(session, GameServer.FRIEND_ERRORS[result.reason], result.text);
  }

  /** Código do protocolo para cada recusa de pedido de amizade. */
  private static readonly FRIEND_ERRORS: Readonly<Record<FriendFailure, ErrorCode>> = {
    player_not_found: ErrorCode.PlayerNotFound,
    invalid_friend_request: ErrorCode.InvalidFriendRequest,
    already_friends: ErrorCode.AlreadyFriends,
    friend_request_pending: ErrorCode.FriendRequestPending,
    friend_request_not_found: ErrorCode.FriendRequestNotFound,
    friend_list_full: ErrorCode.FriendListFull,
  };

  /** Manda `message` ao jogador se ele está online (fake de teste/offline: nada). */
  private sendTo(playerId: string, message: ServerMessage): void {
    const socket: WebSocket | undefined = this.online.get(playerId)?.socket;
    if (socket !== undefined && socket.readyState === WebSocket.OPEN) socket.send(encodeServerMessage(message));
  }

  /** Nome do jogador fake de teste `playerId` em alguma zona, ou `undefined` se não for um fake ([SOC-01]). */
  private fakeNameOf(playerId: string): string | undefined {
    for (const zone of this.zones.values()) {
      const name: string | undefined = zone.fakeName(playerId);
      if (name !== undefined) return name;
    }
    return undefined;
  }

  /** Resposta automática a pedido de amizade: a do fake de teste, `reject` para quem oculta pedidos, senão `null`. */
  private friendAutoAnswer(playerId: string): "accept" | "reject" | null {
    for (const zone of this.zones.values()) {
      const auto: "accept" | "reject" | null = zone.autoReplyOf(playerId);
      if (auto !== null) return auto;
    }
    return this.online.get(playerId)?.account?.social.friendRequests === "hide" ? "reject" : null;
  }

  /** Amigos de um jogador online: os da conta + os fakes de teste (só na memória). Offline: só os fakes. */
  private friendIdsOf(playerId: string): string[] {
    const saved: readonly string[] = this.online.get(playerId)?.account?.friends ?? [];
    return [...saved, ...(this.fakeFriends.get(playerId) ?? [])];
  }

  /**
   * `true` se [viewerId] pode ver o perfil (tela de Atributos) de [ownerId] — Configuração → Perfil ([SOC-08]): você
   * mesmo sempre; `public` = todos; `friends` = só amigos; `nobody` = ninguém. Fake de teste (sem conta) = público.
   */
  private canSeeProfile(viewerId: string, ownerId: string): boolean {
    if (viewerId === ownerId) return true;
    const visibility: ProfileVisibility = this.online.get(ownerId)?.account?.social.profile ?? "public";
    if (visibility === "public") return true;
    return visibility === "friends" && this.areFriends(viewerId, ownerId);
  }

  /** `true` se `a` e `b` são amigos (olha os dois lados: o fake não tem lista própria). */
  private areFriends(a: string, b: string): boolean {
    return this.friendIdsOf(a).includes(b) || this.friendIdsOf(b).includes(a);
  }

  /** Atualiza a lista de amigos na conta em memória do jogador online (o banco é gravado à parte). */
  private updateFriends(playerId: string, change: (friends: readonly string[]) => string[]): void {
    const session: Session | undefined = this.online.get(playerId);
    if (session !== undefined && session.account !== null) session.account = { ...session.account, friends: change(session.account.friends) };
  }

  /** `a` e `b` viraram amigos: grava (memória + banco; com fake, só memória) e manda as listas novas aos dois. */
  private befriend(a: string, b: string): void {
    const fakeA: boolean = this.fakeNameOf(a) !== undefined;
    const fakeB: boolean = this.fakeNameOf(b) !== undefined;
    if (fakeA || fakeB) {
      const [real, fake] = fakeA ? [b, a] : [a, b];
      const set: Set<string> = this.fakeFriends.get(real) ?? new Set();
      set.add(fake);
      this.fakeFriends.set(real, set);
    } else {
      this.updateFriends(a, (friends) => (friends.includes(b) ? [...friends] : [...friends, b]));
      this.updateFriends(b, (friends) => (friends.includes(a) ? [...friends] : [...friends, a]));
      this.options.accounts.addFriendship(a, b).catch((error: unknown) => {
        console.error(`[amizade] falha ao salvar a amizade ${a} ↔ ${b}:`, error);
      });
    }
    void this.sendFriends(a);
    void this.sendFriends(b);
  }

  /** "Remover amigo": desfaz dos dois lados (memória + banco) e manda as listas novas ([SOC-04]). */
  private removeFriend(session: Session, otherId: string): void {
    const account: Account | null = session.account;
    if (account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first"));
      return;
    }
    const me: string = account.playerId;
    if (!this.areFriends(me, otherId)) {
      this.sendError(session, ErrorCode.NotFriends, say("srv.friend.not_friends"));
      return;
    }
    const name: string = this.online.get(otherId)?.account?.username ?? this.fakeNameOf(otherId) ?? this.knownNames.get(otherId) ?? "Jogador";
    this.fakeFriends.get(me)?.delete(otherId);
    this.updateFriends(me, (friends) => friends.filter((id) => id !== otherId));
    this.updateFriends(otherId, (friends) => friends.filter((id) => id !== me));
    if (this.fakeNameOf(otherId) === undefined) {
      this.options.accounts.removeFriendship(me, otherId).catch((error: unknown) => {
        console.error(`[amizade] falha ao desfazer a amizade ${me} ↔ ${otherId}:`, error);
      });
    }
    this.sendTo(me, {
      type: ServerMessageType.FriendNotice,
      data: { code: "removed", name, ...say("srv.friend.removed", { name }) },
    });
    void this.sendFriends(me);
    void this.sendFriends(otherId);
  }

  /**
   * Manda `friends` (lista com online/offline) ao jogador, se ele estiver online. Nome de amigo offline desconhecido é
   * buscado no banco uma vez (fica em {@link knownNames}); id sem conta (apagada) não aparece.
   */
  private async sendFriends(playerId: string): Promise<void> {
    if (!this.online.has(playerId)) return;
    const missing: string[] = this.friendIdsOf(playerId).filter((id) => this.nameOfFriend(id) === undefined);
    if (missing.length > 0) {
      try {
        for (const [id, name] of await this.options.accounts.usernamesOf(missing)) this.knownNames.set(id, name);
      } catch (error: unknown) {
        console.error(`[amizade] falha ao buscar nomes dos amigos:`, error);
      }
    }
    // Lista montada DEPOIS da espera: reflete o estado mais novo mesmo que algo tenha mudado no meio.
    const friends: FriendView[] = [];
    for (const id of this.friendIdsOf(playerId)) {
      const name: string | undefined = this.nameOfFriend(id);
      if (name !== undefined) friends.push({ id, name, online: this.online.has(id) || this.fakeNameOf(id) !== undefined });
    }
    friends.sort((x, y) => Number(y.online) - Number(x.online) || x.name.localeCompare(y.name, "pt-BR"));
    this.sendTo(playerId, { type: ServerMessageType.Friends, data: { friends } });
  }

  /** Nome de um amigo: online, fake de teste ou já conhecido; `undefined` = buscar no banco. */
  private nameOfFriend(playerId: string): string | undefined {
    return this.online.get(playerId)?.account?.username ?? this.fakeNameOf(playerId) ?? this.knownNames.get(playerId);
  }

  /** Manda a lista de amigos de novo a cada um destes que estiver online (alguém entrou/saiu do servidor). */
  private refreshFriendsOf(playerIds: readonly string[]): void {
    for (const id of playerIds) void this.sendFriends(id);
  }

  /**
   * Configuração social ("Solicitações de amizade" e "Convites de grupo": Sempre/Ocultar, [SOC-04]): guarda na conta
   * em memória (vale na hora: `friendAutoAnswer` e `hidesGroupInvites` leem dali), salva no banco e confirma com
   * `social_settings`.
   */
  private async changeSocialSettings(session: Session, settings: SocialSettings): Promise<void> {
    const account: Account | null = session.account;
    if (account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first"));
      return;
    }
    session.account = { ...account, social: settings };
    try {
      await this.options.accounts.saveSocialSettings(account.playerId, settings);
    } catch (error: unknown) {
      console.error(`[${session.connectionId}] falha ao salvar a configuração social de ${account.username}:`, error);
    }
    if (session.socket.readyState === WebSocket.OPEN) {
      session.socket.send(encodeServerMessage({ type: ServerMessageType.SocialSettings, data: settings }));
    }
  }

  /** Pedido de grupo de quem está numa zona; recusado vira `error` só para ele ([SOC-03]). */
  private groupRequest(session: Session, request: (zone: Zone, playerId: string) => GroupResult): void {
    if (session.zone === null || session.account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
      return;
    }
    const result: GroupResult = request(session.zone, session.account.playerId);
    if (!result.ok) this.sendError(session, GameServer.GROUP_ERRORS[result.reason], result.text);
  }

  /** Pedido de troca de quem está numa zona; recusado vira `error` só para ele ([SOC-05]). */
  private tradeRequest(session: Session, request: (zone: Zone, playerId: string) => TradeResult): void {
    if (session.zone === null || session.account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
      return;
    }
    const result: TradeResult = request(session.zone, session.account.playerId);
    if (!result.ok) this.sendError(session, GameServer.TRADE_ERRORS[result.reason], result.text);
  }

  /** Código do protocolo para cada recusa de pedido de troca (mesmos nomes). */
  private static readonly TRADE_ERRORS: Readonly<Record<TradeFailure, ErrorCode>> = {
    player_not_found: ErrorCode.PlayerNotFound,
    invalid_trade: ErrorCode.InvalidTrade,
    trade_too_far: ErrorCode.TradeTooFar,
    trade_busy: ErrorCode.TradeBusy,
    trade_request_not_found: ErrorCode.TradeRequestNotFound,
    not_in_trade: ErrorCode.NotInTrade,
    trade_not_ready: ErrorCode.TradeNotReady,
  };

  /**
   * A troca aconteceu ([SOC-05]): troca a mochila da conta (as moedas já vieram pelo `onProgress`), salva e manda o
   * `inventory`. O vestido não muda, então a zona não precisa refazer arma/cartas/aparência.
   */
  private async applyTradeBag(session: Session, bag: readonly ItemStack[]): Promise<void> {
    const account: Account | null = session.account;
    if (account === null) return;
    const inventory: Account["inventory"] = { ...account.inventory, bag: [...bag] };
    session.account = { ...account, inventory };
    this.sendInventory(session);
    try {
      await this.options.accounts.saveInventory(account.playerId, inventory);
    } catch (error: unknown) {
      console.error(`[${session.connectionId}] falha ao salvar inventário (troca) de ${account.username}:`, error);
    }
  }

  /** Código do protocolo para cada recusa de pedido de grupo (mesmos nomes). */
  private static readonly GROUP_ERRORS: Readonly<Record<GroupFailure, ErrorCode>> = {
    player_not_found: ErrorCode.PlayerNotFound,
    not_group_leader: ErrorCode.NotGroupLeader,
    invalid_invite: ErrorCode.InvalidInvite,
    invite_not_found: ErrorCode.InviteNotFound,
    already_in_group: ErrorCode.AlreadyInGroup,
    not_in_group: ErrorCode.NotInGroup,
  };

  /**
   * Checagens comuns antes de autenticar. Devolve `false` (e já respondeu) se não pode seguir.
   * Pacote do jogo desatualizado → `update_required` e fecha (antes da versão do protocolo: um cliente velho com
   * protocolo velho também é mandado atualizar sozinho, em vez de só ver o erro). Versão do protocolo errada fecha a
   * conexão: um cliente desatualizado não deve nem tentar.
   */
  private canAuthenticate(session: Session, data: { readonly version: number; readonly client?: ClientBuild }): boolean {
    const version: number = data.version;
    if (session.account !== null) {
      this.sendError(session, ErrorCode.AlreadyAuthenticated, say("srv.already_authenticated"));
      return false;
    }
    if (session.authenticating) {
      this.sendError(session, ErrorCode.BadMessage, say("srv.auth_in_progress"));
      return false;
    }
    session.client = data.client ?? null;
    const published: number | undefined = this.outdatedBy(session.client);
    if (published !== undefined) {
      this.requireUpdate(session, published);
      return false;
    }
    if (version !== PROTOCOL_VERSION) {
      this.reject(session, ErrorCode.VersionMismatch, say("srv.version_mismatch", { client: version, server: PROTOCOL_VERSION }));
      return false;
    }
    return true;
  }

  private async handleRegister(session: Session, data: RegisterData): Promise<void> {
    if (!this.canAuthenticate(session, data)) return;
    const username: string = data.username.trim();
    const email: string = data.email.trim();
    if (!isValidUsername(username)) return this.authError(session, ErrorCode.InvalidUsername, false);
    if (!isValidEmail(email)) return this.authError(session, ErrorCode.InvalidEmail, false);
    if (isForbiddenUsername(username, isGuestEmail(normalizeKey(email)))) return this.authError(session, ErrorCode.UsernameForbidden, false);
    if (!isValidPassword(data.password)) return this.authError(session, ErrorCode.InvalidPassword, false);

    const result: RegisterResult | undefined = await this.runAuth(session, () =>
      this.options.accounts.register(username, email, data.password),
    );
    if (result === undefined) return;
    if (!result.ok) {
      const code: keyof typeof AUTH_MESSAGES = result.reason === "username_taken" ? ErrorCode.UsernameTaken : ErrorCode.EmailTaken;
      return this.authError(session, code, false);
    }
    this.authenticated(session, result.account, result.sessionToken, "cadastro");
  }

  private async handleLogin(session: Session, data: LoginData): Promise<void> {
    if (!this.canAuthenticate(session, data)) return;
    const result: AuthSuccess | null | undefined = await this.runAuth(session, () =>
      this.options.accounts.login(data.login, data.password),
    );
    if (result === undefined) return;
    if (result === null) return this.authError(session, ErrorCode.InvalidCredentials, true);
    this.authenticated(session, result.account, result.sessionToken, "login");
  }

  /**
   * Esqueci a senha ([INFRA-13]): manda o código se a conta existir, e responde `password_reset_sent` SEMPRE (não diz
   * se a conta existe). Falha do e-mail só vai para o log.
   */
  private async handleResetRequest(session: Session, data: PasswordResetRequestData): Promise<void> {
    if (!this.canAuthenticate(session, data)) return;
    const result: ResetRequestResult | undefined = await this.runAuth(session, async (): Promise<ResetRequestResult> => {
      try {
        return await this.passwordReset.request(data.login.trim());
      } catch (error: unknown) {
        console.error(`[${session.connectionId}] falha ao mandar o e-mail de recuperar senha:`, error);
        return "failed";
      }
    });
    if (result === undefined) return;
    if (this.options.log) console.log(`[${session.connectionId}] recuperar senha: ${result}`);
    session.socket.send(encodeServerMessage({ type: ServerMessageType.PasswordResetSent, data: {} }));
  }

  /** Troca a senha com o código: errado conta como falha de autenticação (freio de {@link MAX_AUTH_FAILURES}). */
  private async handleResetConfirm(session: Session, data: PasswordResetConfirmData): Promise<void> {
    if (!this.canAuthenticate(session, data)) return;
    if (!isValidPassword(data.password)) return this.authError(session, ErrorCode.InvalidPassword, false);
    const result: ResetConfirmResult | undefined = await this.runAuth(session, () =>
      this.passwordReset.confirm(data.login.trim(), data.code, data.password),
    );
    if (result === undefined) return;
    if (!result.ok) return this.authError(session, ErrorCode.InvalidResetCode, true);
    if (this.options.log) console.log(`[${session.connectionId}] senha trocada pelo código do e-mail`);
    // As sessões salvas já caíram no banco; quem estiver jogando com esta conta agora também sai.
    const online: Session | undefined = this.online.get(result.playerId);
    if (online !== undefined) {
      void this.leaveZone(online);
      online.socket.close(CloseCode.Replaced, "senha trocada");
    }
    session.socket.send(encodeServerMessage({ type: ServerMessageType.PasswordResetDone, data: {} }));
  }

  private async handleResume(session: Session, data: ResumeData): Promise<void> {
    if (!this.canAuthenticate(session, data)) return;
    const account: Account | null | undefined = await this.runAuth(session, () =>
      this.options.accounts.resume(data.sessionToken),
    );
    if (account === undefined) return;
    if (account === null) return this.authError(session, ErrorCode.InvalidSession, true);
    this.authenticated(session, account, data.sessionToken, "sessão");
  }

  /**
   * Roda uma operação de conta marcando a sessão como "autenticando". Erro do banco → `server_error`
   * e fecha. Devolve `undefined` se não deve seguir (erro, ou a conexão caiu enquanto esperava).
   */
  private async runAuth<T>(session: Session, operation: () => Promise<T>): Promise<T | undefined> {
    session.authenticating = true;
    try {
      const result: T = await operation();
      return session.socket.readyState === WebSocket.OPEN ? result : undefined;
    } catch (error: unknown) {
      console.error(`[${session.connectionId}] falha ao acessar as contas:`, error);
      this.reject(session, ErrorCode.ServerError, say("srv.accounts_unavailable"));
      return undefined;
    } finally {
      session.authenticating = false;
    }
  }

  /**
   * Responde um erro de autenticação. Se `countsAsFailure` (senha/sessão errada), soma uma falha e,
   * passando de {@link MAX_AUTH_FAILURES}, fecha a conexão com `too_many_attempts`.
   */
  private authError(session: Session, code: keyof typeof AUTH_MESSAGES, countsAsFailure: boolean): void {
    if (countsAsFailure) {
      session.authFailures++;
      if (session.authFailures >= MAX_AUTH_FAILURES) {
        this.reject(session, ErrorCode.TooManyAttempts, say("srv.too_many_attempts"));
        return;
      }
    }
    this.sendError(session, code, AUTH_MESSAGES[code]);
  }

  /** Autenticação aceita: derruba outra conexão da mesma conta e responde `auth_ok`. */
  private authenticated(session: Session, account: Account, sessionToken: string, kind: AuthKind): void {
    const previous: Session | undefined = this.online.get(account.playerId);
    if (previous !== undefined && previous !== session) {
      // Na arena ([JOGO-28]): a antiga solta a partida (vira queda; a nova volta no `join`), sem salvar posição.
      if (previous.arena !== null) {
        this.colosseum.disconnect(account.playerId, Date.now());
        previous.arena = null;
        previous.zone = null;
      }
      // Na Horda ([JOGO-42]): idem (o corpo fica; a nova conexão volta no `join`).
      if (previous.horde !== null) {
        this.horde.disconnect(account.playerId);
        previous.horde = null;
        previous.zone = null;
      }
      // A antiga sai da zona (salvando a posição) e é fechada; a nova assume.
      void this.leaveZone(previous);
      previous.socket.close(CloseCode.Replaced, "entrou em outra conexão");
    }
    const wasOnline: boolean = this.online.has(account.playerId);
    session.account = account;
    session.sessionToken = sessionToken;
    this.online.set(account.playerId, session);
    this.knownNames.set(account.playerId, account.username);
    session.socket.send(
      encodeServerMessage({
        type: ServerMessageType.AuthOk,
        data: {
          playerId: account.playerId,
          username: account.username,
          sessionToken,
          body: account.body,
          social: account.social,
          staff: isTicketStaff(account),
          admin: account.admin,
        },
      }),
    );
    // Tickets respondidos enquanto estava fora ([SOC-10]).
    for (const ticket of this.tickets.takeUnseen(account.playerId)) {
      session.socket.send(encodeServerMessage({ type: ServerMessageType.TicketAnswered, data: { ticketId: ticket.id, title: ticket.title } }));
    }
    this.sendInventory(session);
    // Loja premium ([JOGO-27]): saldo e pedras/proteções (o ferreiro e a Loja mostram).
    this.sendPremium(session);
    // Pedras garantidas compradas (contador) viram rubis brancos na mochila ([JOGO-39]).
    void this.deliverWhiteRubies(session);
    void this.sendFriends(account.playerId);
    // A guilda dele; os guildeiros online passam a vê-lo online ([SOC-06]).
    this.guilds.sendGuild(account.playerId);
    if (!wasOnline) this.guilds.refreshMember(account.playerId);
    // Os amigos online passam a vê-lo online ([SOC-04]).
    if (!wasOnline) this.refreshFriendsOf(account.friends);
    this.log(`[auth] ${account.username} autenticou (${kind})`);
  }

  /** Manda o inventário da conta desta sessão (vestido + mochila + o que cada item faz). */
  private sendInventory(session: Session): void {
    if (session.account === null || session.socket.readyState !== WebSocket.OPEN) return;
    const extraTabs: number = bonusStorageTabs(session.account.premium, Date.now());
    session.socket.send(encodeServerMessage({ type: ServerMessageType.Inventory, data: inventoryView(session.account.inventory, extraTabs) }));
  }

  /**
   * Aplica uma troca no inventário (regras em `src/items/inventory.ts`): se aceita, salva no banco e
   * manda o inventário novo; se recusada, manda o erro e nada muda. Ver mmo-docs [JOGO-04].
   */
  private async changeInventory(session: Session, change: (inventory: Account["inventory"]) => InventoryResult): Promise<void> {
    const account: Account | null = session.account;
    if (account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first"));
      return;
    }
    const result: InventoryResult = change(account.inventory);
    if (!result.ok) {
      this.sendError(session, GameServer.inventoryError(result.reason), GameServer.INVENTORY_MESSAGES[result.reason]);
      return;
    }
    session.account = { ...account, inventory: result.inventory };
    // A arma, as cartas e a aparência podem ter mudado: a zona acompanha.
    session.zone?.setLoadout(
      account.playerId,
      basicAttackOf(result.inventory),
      equippedAbilities(result.inventory),
      lookOf(result.inventory),
      bonusHpOf(result.inventory),
      attributeEffectsOf(result.inventory),
      lookLevelsOf(result.inventory),
    );
    // Item oferecido numa troca aberta pode ter sido vestido/fundido/movido ([SOC-05]).
    session.zone?.tradeBelongingsChanged(account.playerId);
    try {
      await this.options.accounts.saveInventory(account.playerId, result.inventory);
    } catch (error: unknown) {
      console.error(`[${session.connectionId}] falha ao salvar inventário de ${account.username}:`, error);
    }
    this.sendInventory(session);
  }

  /**
   * Melhoria no ferreiro ([JOGO-16]): a zona confere a distância, as moedas e sorteia (`Zone.upgradeItem`, que já
   * desconta as moedas e salva o progresso). Responde `upgrade_result`; se subiu de nível, salva o inventário, a zona
   * passa a usar os atributos novos (se o item está vestido) e vai o `inventory` novo.
   * [stone] = rubi do encaixe da pedra ([JOGO-39]): soma o bônus dele à chance; é gasto sempre (deu certo ou não), mas só
   * se a chance sem ele for menor que 100% (até o +5 nunca falha); sem o rubi, recusa sem cobrar.
   */
  private async handleUpgrade(session: Session, uid: string, attribute: AttributeId, stone: string | null): Promise<void> {
    const zone: Zone | null = session.zone;
    if (session.account === null || zone === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
      return;
    }
    const playerId: string = session.account.playerId;
    // Melhoria guiada do tutorial ([JOGO-40]): com o rubi vermelho, a chance base simulada deixa o rubi ter efeito no +0.
    const inUpgradeStep: boolean = session.account.tutorial === TutorialStep.Upgrade;
    // No passo guiado a melhoria só vale com o rubi (a chance mostrada é a simulada, 59%, com ou sem rubi): sem ele, recusa.
    if (inUpgradeStep && stone === null) {
      this.sendError(session, GameServer.UPGRADE_ERRORS.no_stone, GameServer.UPGRADE_MESSAGES.no_stone);
      return;
    }
    const guided: boolean = inUpgradeStep && stone === TUTORIAL_STONE;
    const result = zone.upgradeItem(playerId, session.account.inventory, uid, attribute, stone, guided ? TUTORIAL_BASE_CHANCE : null);
    if (!result.ok) {
      this.sendError(session, GameServer.UPGRADE_ERRORS[result.reason], GameServer.UPGRADE_MESSAGES[result.reason]);
      return;
    }
    const level: number = result.stack.level ?? 0;
    const points: number = result.success ? (result.stack.attrs?.[attribute] ?? 0) - (GameServer.pointsBefore(session.account.inventory, uid, attribute)) : 0;
    // O onProgress da zona já trocou o progresso (moedas) na sessão: lê a conta de novo antes de mexer nela.
    const account: Account | null = session.account;
    // Salva quando subiu ou quando gastou a pedra (o inventário novo vem sem o rubi, mesmo na falha).
    const changed: boolean = result.inventory !== account?.inventory;
    if (changed && account !== null) {
      session.account = { ...account, inventory: result.inventory };
      zone.setLoadout(
        playerId,
        basicAttackOf(result.inventory),
        equippedAbilities(result.inventory),
        lookOf(result.inventory),
        bonusHpOf(result.inventory),
        attributeEffectsOf(result.inventory),
        lookLevelsOf(result.inventory),
      );
      try {
        await this.options.accounts.saveInventory(playerId, result.inventory);
      } catch (error: unknown) {
        console.error(`[${session.connectionId}] falha ao salvar inventário (ferreiro) de ${account.username}:`, error);
      }
    }
    if (session.socket.readyState === WebSocket.OPEN) {
      session.socket.send(
        encodeServerMessage({ type: ServerMessageType.UpgradeResult, data: { uid, success: result.success, cost: result.cost, attribute, level, points } }),
      );
    }
    if (changed) this.sendInventory(session);
    // Moedas gastas e, se subiu, o item mudou: a troca aberta confere a oferta ([SOC-05]).
    zone.tradeBelongingsChanged(playerId);
    // Deu certo ou não, usou o rubi no ferreiro: passo do tutorial feito (depois de gravar o inventário, os presentes do próximo passo mexem nele).
    if (guided) this.advanceTutorial(session, TutorialStep.Upgrade);
  }

  // --- Tutorial da primeira entrada ([JOGO-40]) ---

  /** Manda o passo atual do tutorial. [fresh] = acabou de mudar (o cliente toca o aviso). */
  private sendTutorial(session: Session, fresh: boolean): void {
    const account: Account | null = session.account;
    if (account === null || session.socket.readyState !== WebSocket.OPEN) return;
    session.socket.send(encodeServerMessage({ type: ServerMessageType.Tutorial, data: { step: account.tutorial, fresh } }));
  }

  /** Vai ao passo [step]: grava na conta, avisa o cliente e entrega o que o passo novo precisa. */
  private setTutorialStep(session: Session, step: TutorialStepId): void {
    const account: Account | null = session.account;
    if (account === null) return;
    session.account = { ...account, tutorial: step };
    this.options.accounts.saveTutorial(account.playerId, step).catch((error: unknown) => {
      console.error(`[${session.connectionId}] falha ao salvar o tutorial de ${account.username}:`, error);
    });
    this.sendTutorial(session, true);
    this.tutorialStepEntered(session, step);
  }

  /** Passa do passo [from] para o próximo, se a conta está nele (ignora o resto). */
  private advanceTutorial(session: Session, from: TutorialStepId): void {
    if (session.account?.tutorial !== from) return;
    this.setTutorialStep(session, nextTutorialStep(from));
  }

  /** Completa a mochila com [itemId] até [amount] unidades (pilhas somadas); não tira nada. */
  private topUpStackable(session: Session, itemId: string, amount: number): void {
    const account: Account | null = session.account;
    if (account === null) return;
    const missing: number = amount - countInBag(account.inventory, itemId);
    if (missing > 0) this.giveStackable(session, itemId, missing);
  }

  /**
   * Entrega o que o passo [step] precisa: fragmentos de rubi (passos da Bancada), o rubi e as moedas da melhoria, e o
   * prêmio ao concluir. Roda de novo ao entrar na zona (retomar), então só completa o que falta. O passo `Hunt` já
   * termina se a conta tem o nível.
   */
  private tutorialStepEntered(session: Session, step: TutorialStepId): void {
    const account: Account | null = session.account;
    const zone: Zone | null = session.zone;
    if (account === null || zone === null) return;
    switch (step) {
      case TutorialStep.Alchemy:
      case TutorialStep.Craft:
        // Já fez o rubi vermelho: não precisa dos fragmentos.
        if (countInBag(account.inventory, TUTORIAL_STONE) === 0) this.topUpStackable(session, "ruby_fragment", TUTORIAL_FRAGMENTS);
        return;
      case TutorialStep.Upgrade: {
        this.topUpStackable(session, TUTORIAL_STONE, 1);
        // Sem nenhuma arma (conta que não escolheu uma, [CLI-09]): ganha a espada para ter o que melhorar.
        const current: Inventory = session.account?.inventory ?? account.inventory;
        if (current.equipped.hand === null && !current.bag.some((stack) => getItem(stack.itemId)?.slot === "hand")) {
          const given: InventoryResult = addToBag(current, { uid: newItemUid(), itemId: TUTORIAL_FALLBACK_WEAPON });
          if (given.ok) this.applyTutorialInventory(session, given.inventory);
        }
        const cost: number = upgradeCost(account.inventory.equipped.hand?.level ?? 0);
        const gold: number = session.account?.progress.gold ?? 0;
        if (gold < cost) zone.addGold(account.playerId, cost - gold);
        return;
      }
      case TutorialStep.Hunt:
        if (account.progress.level >= TUTORIAL_TARGET_LEVEL) this.advanceTutorial(session, TutorialStep.Hunt);
        return;
      case TutorialStep.Done:
        zone.addGold(account.playerId, TUTORIAL_REWARD.gold);
        zone.awardXp(account.playerId, TUTORIAL_REWARD.xp);
        for (const [itemId, count] of Object.entries(TUTORIAL_REWARD.items)) this.giveStackable(session, itemId, count);
        return;
      default:
        return;
    }
  }

  /** Troca o inventário da conta (presente do tutorial): guarda na sessão, grava e manda ao cliente. */
  private applyTutorialInventory(session: Session, inventory: Inventory): void {
    const account: Account | null = session.account;
    if (account === null) return;
    session.account = { ...account, inventory };
    this.sendInventory(session);
    this.options.accounts.saveInventory(account.playerId, inventory).catch((error: unknown) => {
      console.error(`[${session.connectionId}] falha ao salvar inventário (tutorial) de ${account.username}:`, error);
    });
  }

  /** Entrou numa zona: retoma o tutorial (avisa o passo e entrega o que falta); chegar à Campina conclui o passo `Field`. */
  private tutorialZoneEntered(session: Session, zone: Zone): void {
    const step: number | undefined = session.account?.tutorial;
    if (step === undefined || !isTutorialActive(step)) return;
    if (step === TutorialStep.Field && zone.config.id === TUTORIAL_FIELD_ZONE) {
      this.advanceTutorial(session, TutorialStep.Field);
      return;
    }
    this.sendTutorial(session, false);
    this.tutorialStepEntered(session, readTutorialStep(step));
  }

  /** Lançou a carta [abilityId] com sucesso: o ataque simples conclui o passo `Attack`, qualquer outra o `Skill`. */
  private tutorialCast(session: Session, abilityId: string): void {
    const account: Account | null = session.account;
    if (account === null || !isTutorialActive(account.tutorial)) return;
    const basic: boolean = abilityId === basicAttackOf(account.inventory).id;
    this.advanceTutorial(session, basic ? TutorialStep.Attack : TutorialStep.Skill);
  }

  /**
   * O cliente avisou que terminou um passo que só ele enxerga ([JOGO-40]): andar, chegar no Ferreiro, chegar na Bancada.
   * Vale só se for o passo atual; chegar nas estações o servidor confere pela distância.
   */
  private handleTutorialAck(session: Session, step: number): void {
    const account: Account | null = session.account;
    const zone: Zone | null = session.zone;
    if (account === null || zone === null || account.tutorial !== step || !isAckStep(step)) return;
    if (step === TutorialStep.Smith && !zone.nearCraftStation(account.playerId, "furnace")) return;
    if (step === TutorialStep.Alchemy && !zone.nearCraftStation(account.playerId, "alchemy")) return;
    this.advanceTutorial(session, step);
  }

  // --- Loja premium ([JOGO-27]) ---

  /** Anúncios que [account] pode ter no Mercado: {@link MAX_LISTINGS} + vagas da Loja premium (permanentes + VIP). */
  private static maxListings(account: Account): number {
    return MAX_LISTINGS + bonusMarketSlots(account.premium, Date.now());
  }

  /** Nome exibido de um produto/pacote (histórico e resultado). */
  private static premiumName(kind: "pack" | "product", id: string): string {
    if (kind === "product") return getPremiumProduct(id)?.name ?? id;
    const pack = getPremiumPack(id);
    return pack === undefined ? id : `${pack.diamonds} Diamantes`;
  }

  /** O que a conta tem e o que a Loja vende, como o cliente vê ({@link PremiumData}). */
  private premiumData(account: Account): PremiumData {
    const premium: PremiumState = account.premium;
    const now: number = Date.now();
    const seconds = (until: number): number => Math.max(0, Math.ceil((until - now) / 1000));
    const bagSlots: number = account.inventory.bagSlots ?? 0;
    const offerView = (offer: Offer | null): ShowcaseOfferView | null => {
      const product: PremiumProduct | undefined = offer === null ? undefined : getPremiumProduct(offer.productId);
      if (offer === null || product === undefined) return null;
      return { productId: offer.productId, price: discounted(product.price, offer.discount), basePrice: product.price, discount: offer.discount, endsIn: seconds(offer.endsAtMs) };
    };
    const showcase = showcaseAt(now);
    const renameProduct: PremiumProduct | undefined = getPremiumProduct("rename");
    return {
      diamonds: premium.diamonds,
      vipSeconds: seconds(premium.vipUntil),
      xpBoostSeconds: seconds(premium.xpBoostUntil),
      upgradeStones: premium.upgradeStones,
      deathProtections: premium.deathProtections,
      marketSlots: bonusMarketSlots(premium, now),
      products: PREMIUM_PRODUCTS.filter(isProductReleased).map((product) => {
        const discount: number = discountOf(product.id, now);
        return {
          id: product.id,
          category: product.category,
          name: product.name,
          description: product.description,
          price: discounted(product.price, discount),
          basePrice: product.price,
          discount,
          once: product.once,
          owned: ownsProduct(premium, product, bagSlots),
          ...(product.cosmetic === null ? {} : { cosmetic: { id: product.cosmetic.id, kind: product.cosmetic.kind, set: product.cosmetic.set } }),
        };
      }),
      packs: PREMIUM_PACKS.map((pack) => ({ id: pack.id, diamonds: pack.diamonds, prices: pack.prices, doubled: !premium.packsBought.includes(pack.id) })),
      testPurchases: this.options.testPurchases === true,
      showcase: {
        banner: offerView(showcase.banner),
        daily: showcase.daily.map(offerView).filter((offer): offer is ShowcaseOfferView => offer !== null),
      },
      cosmetics: premium.cosmetics,
      wardrobe: {
        sets: GameServer.definedEntries(premium.wardrobe.sets),
        weapons: GameServer.definedEntries(premium.wardrobe.weapons),
        aura: premium.wardrobe.aura,
        trail: premium.wardrobe.trail,
      },
      bagSlots,
      rename: {
        price: renameProduct === undefined ? 0 : discounted(renameProduct.price, discountOf("rename", now)),
        availableIn: seconds(renameAvailableAt(account.renamedAt)),
        reserved: activeReservations(account.nameKeys, now).map((entry) => ({ username: entry.username, expiresIn: seconds(entry.until ?? now) })),
      },
      guest: account.guest,
    };
  }

  /** Só as entradas com valor de [record] (o Guarda-roupa guarda `Partial`). */
  private static definedEntries(record: Readonly<Partial<Record<string, string>>>): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(record)) if (value !== undefined) result[key] = value;
    return result;
  }

  /** Manda o `premium` (saldo, efeitos, catálogo). Só autenticado. */
  private sendPremium(session: Session): void {
    if (session.account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first_short"));
      return;
    }
    if (session.socket.readyState !== WebSocket.OPEN) return;
    session.socket.send(encodeServerMessage({ type: ServerMessageType.Premium, data: this.premiumData(session.account) }));
  }

  /**
   * Troca o estado da Loja premium da conta: na sessão (na hora, síncrono: duas compras seguidas leem o saldo novo) e no
   * banco. Manda o `premium` novo.
   */
  private async setPremium(session: Session, premium: PremiumState): Promise<void> {
    const account: Account | null = session.account;
    if (account === null) return;
    session.account = { ...account, premium };
    this.sendPremium(session);
    try {
      await this.options.accounts.savePremium(account.playerId, premium);
    } catch (error: unknown) {
      console.error(`[${session.connectionId}] falha ao salvar a Loja premium de ${account.username}:`, error);
    }
  }

  /**
   * Recusa da Loja premium antes de decidir ([JOGO-27]): sem conta, convidado (`premium_guest`) ou outra compra desta
   * conexão em andamento (`purchase_pending`). `null` = pode seguir (a conta).
   */
  private premiumGate(session: Session): Account | null {
    const account: Account | null = session.account;
    if (account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first_short"));
      return null;
    }
    if (account.guest) {
      this.sendError(session, ErrorCode.PremiumGuest, say("srv.premium.guest"));
      return null;
    }
    if (session.purchasePending) {
      this.sendError(session, ErrorCode.PurchasePending, say("srv.purchase_pending"));
      return null;
    }
    return account;
  }

  /**
   * O preço mudou entre o cliente mostrar e confirmar (oferta da Vitrine virou): manda o `premium` atualizado e
   * `premium_price_changed` com o preço atual; nada é cobrado. `true` = mudou (pare aqui).
   */
  private priceChanged(session: Session, productId: string, expectedPrice: number, price: number): boolean {
    if (price === expectedPrice) return false;
    this.sendPremium(session);
    if (session.socket.readyState === WebSocket.OPEN) {
      session.socket.send(encodeServerMessage({ type: ServerMessageType.PremiumPriceChanged, data: { productId, price } }));
    }
    return true;
  }

  /**
   * Compra um produto com Diamantes ([JOGO-27]) pelo preço do instante (com o desconto da Vitrine): se o cliente
   * mostrou outro preço, `premium_price_changed` sem cobrar. Decide e grava no servidor (atômico com o saldo, na
   * sessão). A aba do Armazém e o +10 mochila mexem no inventário: gravados junto com a Loja e vai o `inventory`.
   * Uma compra por vez por conexão ({@link Session.purchasePending}).
   */
  private async handlePremiumBuy(session: Session, productId: string, expectedPrice: number): Promise<void> {
    const account: Account | null = this.premiumGate(session);
    if (account === null) return;
    const now: number = Date.now();
    const price: number | null = priceOf(productId, now);
    if (price !== null && this.priceChanged(session, productId, expectedPrice, price)) return;
    const result = buyProduct(account.premium, productId, now, { price: price ?? 0, bagSlots: account.inventory.bagSlots ?? 0 });
    if (!result.ok) {
      this.sendError(session, GameServer.PREMIUM_ERRORS[result.reason], GameServer.PREMIUM_MESSAGES[result.reason]);
      return;
    }
    session.purchasePending = true;
    try {
      this.log(`[loja] ${account.username} comprou ${result.product.id} por ${result.paid} diamantes`);
      if (session.socket.readyState === WebSocket.OPEN) {
        session.socket.send(
          encodeServerMessage({ type: ServerMessageType.PremiumResult, data: { kind: "product", id: result.product.id, name: result.product.name, diamonds: result.paid } }),
        );
      }
      if (result.storageTab || result.bagSlots) {
        const inventory: Inventory = result.storageTab
          ? { ...account.inventory, storageTabs: (account.inventory.storageTabs ?? 0) + 1 }
          : { ...account.inventory, bagSlots: BAG_BONUS_SLOTS };
        session.account = { ...account, inventory, premium: result.state };
        this.sendPremium(session);
        await this.options.accounts.savePurchase(account.playerId, result.state, inventory).catch((error: unknown) => {
          console.error(`[${session.connectionId}] falha ao salvar a compra de ${account.username}:`, error);
        });
      } else {
        await this.setPremium(session, result.state);
      }
      if (result.storageTab || result.bagSlots || result.product.id === "vip_30d") this.sendInventory(session);
      if (result.product.id === "upgrade_stone") await this.deliverWhiteRubies(session);
    } finally {
      session.purchasePending = false;
    }
  }

  /**
   * Muda o Guarda-roupa ([JOGO-37]): confere que possui e o conjunto certo, grava na conta e, fora do Coliseu, troca na
   * zona (todos veem só se o visual efetivo mudar). No Coliseu grava, mas a partida segue com o visual da fila.
   */
  private async handleWardrobeSet(session: Session, request: WardrobeSetData): Promise<void> {
    const account: Account | null = this.premiumGate(session);
    if (account === null) return;
    const wardrobe = changeWardrobe(account.premium.wardrobe, account.premium.cosmetics, request);
    if (typeof wardrobe === "string") {
      const text: ServerText = wardrobe === "cosmetic_not_owned" ? say("srv.wardrobe.not_owned") : say("srv.wardrobe.wrong_set");
      this.sendError(session, wardrobe === "cosmetic_not_owned" ? ErrorCode.CosmeticNotOwned : ErrorCode.CosmeticWrongSet, text);
      return;
    }
    await this.setPremium(session, { ...account.premium, wardrobe });
    if (session.arena === null) session.zone?.setWardrobe(account.playerId, wardrobe);
  }

  /** Mensagens (em português) das recusas da troca de nome ([JOGO-38]). */
  private static readonly RENAME_MESSAGES: Readonly<Record<RenameCheckFailure | RenameFailure, readonly [ErrorCode, ServerText]>> = {
    invalid_username: [ErrorCode.InvalidUsername, say("srv.rename.invalid_username")],
    username_forbidden: [ErrorCode.UsernameForbidden, say("srv.rename.forbidden")],
    same_username: [ErrorCode.SameUsername, say("srv.rename.same_username")],
    rename_cooldown: [ErrorCode.RenameCooldown, say("srv.rename.cooldown")],
    username_taken: [ErrorCode.UsernameTaken, say("srv.rename.taken")],
    username_reserved: [ErrorCode.UsernameReserved, say("srv.rename.reserved")],
    not_enough_diamonds: [ErrorCode.NotEnoughDiamonds, say("srv.premium.not_enough_diamonds")],
  };

  /** Data `DD/MM/AAAA` (Brasília) de [ms], para a mensagem da espera de 30 dias. */
  private static brDate(ms: number): string {
    const day: Date = new Date(ms + BRT_OFFSET_MS);
    const two = (n: number): string => String(n).padStart(2, "0");
    return `${two(day.getUTCDate())}/${two(day.getUTCMonth() + 1)}/${day.getUTCFullYear()}`;
  }

  /**
   * Troca o nome pagando com Diamantes ([JOGO-38]). Bloqueada em combate e no Coliseu (pelas listas), em troca com
   * jogador e na fila do Coliseu (`rename_blocked`). Confere formato/proibidos/espera, o preço (`price_changed`) e
   * grava tudo numa escrita só no banco; **só cobra se a troca for aceita**. Depois o nome novo aparece em todo lugar
   * ({@link applyRename}).
   */
  private async handlePremiumRename(session: Session, username: string, expectedPrice: number): Promise<void> {
    const account: Account | null = this.premiumGate(session);
    if (account === null) return;
    const me: string = account.playerId;
    if (session.zone?.inTrade(me) === true || this.colosseum.queuedMode(me) !== null || this.colosseum.matchOf(me) !== undefined || this.horde.isQueued(me) || this.horde.matchOf(me) !== undefined) {
      this.sendError(session, ErrorCode.RenameBlocked, say("srv.rename.blocked"));
      return;
    }
    const now: number = Date.now();
    const check = checkRename(account, username, now, isValidUsername);
    if (!check.ok) {
      const [code, text] = GameServer.RENAME_MESSAGES[check.reason];
      // Espera de 30 dias: a data vai crua (ms) e o cliente formata no idioma; no português, DD/MM/AAAA de Brasília.
      const until: number | undefined = check.availableAt;
      this.sendError(session, code, until === undefined ? text : say("srv.rename.cooldown_until", { date: until }, { date: GameServer.brDate(until) }));
      return;
    }
    const price: number = priceOf("rename", now) ?? 0;
    if (this.priceChanged(session, "rename", expectedPrice, price)) return;
    if (account.premium.diamonds < price) {
      this.sendError(session, ErrorCode.NotEnoughDiamonds, say("srv.premium.not_enough_diamonds"));
      return;
    }
    session.purchasePending = true;
    try {
      const premium: PremiumState = chargeProduct(account.premium, "rename", price, now);
      const result = await this.options.accounts.renameAccount(me, { username: username.trim(), price, premium, nowMs: now, ignoreCooldown: check.returning });
      if (!result.ok) {
        const [code, text] = GameServer.RENAME_MESSAGES[result.reason];
        this.sendError(session, code, text);
        return;
      }
      const oldName: string = account.username;
      const current: Account = session.account ?? account;
      session.account = { ...current, username: result.username, premium, renamedAt: result.renamedAt, nameKeys: result.nameKeys, nameHistory: result.nameHistory };
      this.log(`[loja] ${oldName} trocou o nome para ${result.username} por ${price} diamantes`);
      if (session.socket.readyState === WebSocket.OPEN) {
        session.socket.send(encodeServerMessage({ type: ServerMessageType.PremiumResult, data: { kind: "rename", id: "rename", name: result.username, diamonds: price } }));
        session.socket.send(
          encodeServerMessage({ type: ServerMessageType.RenameResult, data: { username: result.username, nextRenameIn: Math.ceil(RENAME_COOLDOWN_MS / 1000) } }),
        );
      }
      this.sendPremium(session);
      this.applyRename(session, result.username);
    } finally {
      session.purchasePending = false;
    }
  }

  /**
   * O nome novo aparece em todo lugar ([JOGO-38]): cache de nomes, guilda (membros e pedidos), anúncios do Mercado,
   * tickets, zona (os outros redesenham o boneco) e amigos online. O ranking acerta sozinho pelo cache dele.
   */
  private applyRename(session: Session, name: string): void {
    const account: Account | null = session.account;
    if (account === null) return;
    const me: string = account.playerId;
    this.knownNames.set(me, name);
    this.guilds.renameMember(me, name);
    this.market.renameSeller(me, name);
    this.tickets.renamePlayer(me, name);
    session.zone?.renamePlayer(me, name);
    this.refreshFriendsOf(account.friends);
  }

  /**
   * Compra um pacote de Diamantes. Etapa 1 ([JOGO-27]): só a compra de TESTE, com {@link GameServerOptions.testPurchases}.
   * A compra real (recibo da Google Play / App Store conferido aqui) é a etapa 2 ([INFRA-14]).
   */
  private async handlePremiumPack(session: Session, packId: string): Promise<void> {
    const account: Account | null = this.premiumGate(session);
    if (account === null) return;
    if (this.options.testPurchases !== true) {
      this.sendError(session, ErrorCode.PurchasesUnavailable, say("srv.premium.purchases_unavailable"));
      return;
    }
    const result = creditPack(account.premium, packId, Date.now(), true);
    if (!result.ok) {
      this.sendError(session, ErrorCode.ItemNotFound, say("srv.premium.pack_not_found"));
      return;
    }
    this.log(`[loja] ${account.username} comprou (teste) ${packId}: +${result.diamonds} diamantes`);
    session.purchasePending = true;
    try {
      if (session.socket.readyState === WebSocket.OPEN) {
        session.socket.send(
          encodeServerMessage({ type: ServerMessageType.PremiumResult, data: { kind: "pack", id: packId, name: GameServer.premiumName("pack", packId), diamonds: result.diamonds } }),
        );
      }
      await this.setPremium(session, result.state);
    } finally {
      session.purchasePending = false;
    }
  }

  /** Manda o histórico de compras da Loja (Menu → Loja → Histórico). */
  private sendPremiumHistory(session: Session): void {
    if (session.account === null || session.socket.readyState !== WebSocket.OPEN) return;
    const entries = session.account.premium.history.map((entry) => ({
      at: entry.at,
      kind: entry.kind,
      id: entry.id,
      name: GameServer.premiumName(entry.kind, entry.id),
      diamonds: entry.diamonds,
      test: entry.test,
    }));
    session.socket.send(encodeServerMessage({ type: ServerMessageType.PremiumHistoryList, data: { entries } }));
  }

  /** Código do protocolo para cada recusa da Loja premium. */
  private static readonly PREMIUM_ERRORS: Readonly<Record<PremiumFailure, ErrorCode>> = {
    product_not_found: ErrorCode.ItemNotFound,
    not_enough_diamonds: ErrorCode.NotEnoughDiamonds,
    already_owned: ErrorCode.AlreadyOwned,
  };

  /** Mensagens (em português) das recusas da Loja premium. */
  private static readonly PREMIUM_MESSAGES: Readonly<Record<PremiumFailure, ServerText>> = {
    product_not_found: say("srv.premium.product_not_found"),
    not_enough_diamonds: say("srv.premium.not_enough_diamonds"),
    already_owned: say("srv.premium.already_owned"),
  };

  /** Manda a lista da Loja do Ferreiro ([JOGO-23]): todas as peças +0 com o preço. */
  private sendShop(session: Session): void {
    if (session.socket.readyState !== WebSocket.OPEN) return;
    const offers = shopItems().flatMap((def) => {
      const item: ItemView | null = itemView({ uid: `shop-${def.id}`, itemId: def.id });
      return item === null ? [] : [{ item, price: buyPrice(def) }];
    });
    session.socket.send(encodeServerMessage({ type: ServerMessageType.Shop, data: { offers } }));
  }

  /**
   * Compra/venda na Loja do Ferreiro ([JOGO-23]): a zona confere a distância e mexe nas moedas (`Zone.shopTrade`);
   * aqui salva o inventário e responde `shop_result` + `inventory`. Só a mochila muda (nada vestido), então o
   * loadout da zona fica igual.
   */
  private async handleShop(session: Session, action: "buy" | "sell", id: string): Promise<void> {
    const zone: Zone | null = session.zone;
    if (session.account === null || zone === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
      return;
    }
    const playerId: string = session.account.playerId;
    const result = zone.shopTrade(playerId, session.account.inventory, action, id);
    if (!result.ok) {
      this.sendError(session, GameServer.SHOP_ERRORS[result.reason], GameServer.SHOP_MESSAGES[result.reason]);
      return;
    }
    // O onProgress da zona já trocou as moedas na sessão: lê a conta de novo antes de mexer nela.
    const account: Account | null = session.account;
    if (account === null) return;
    session.account = { ...account, inventory: result.inventory };
    try {
      await this.options.accounts.saveInventory(playerId, result.inventory);
    } catch (error: unknown) {
      console.error(`[${session.connectionId}] falha ao salvar inventário (loja) de ${account.username}:`, error);
    }
    if (session.socket.readyState === WebSocket.OPEN) {
      session.socket.send(
        encodeServerMessage({ type: ServerMessageType.ShopResult, data: { action, itemId: result.itemId, gold: Math.abs(result.goldDelta) } }),
      );
    }
    this.sendInventory(session);
    zone.tradeBelongingsChanged(playerId);
  }

  // --- Alquimia ([JOGO-34]) ---

  /** Começar a coletar: a zona confere distância e se o ponto está disponível; o item vem por `onGather`. */
  private handleGatherStart(session: Session, nodeId: string): void {
    const zone: Zone | null = session.zone;
    if (session.account === null || zone === null) return this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
    const result = zone.startGather(session.account.playerId, nodeId);
    if (result === "ok") return;
    const text: ServerText = result === "too_far" ? say("srv.gather.too_far") : say("srv.gather.empty");
    this.sendError(session, ErrorCode.GatherUnavailable, text);
  }

  /**
   * Põe [count] unidades de [itemId] na mochila de [session] (completa pilhas), salva e manda o `inventory` (drop de
   * monstro, [JOGO-39]). Mochila cheia: perde o drop. Devolve `true` se coube.
   */
  private giveStackable(session: Session, itemId: string, count: number): boolean {
    const account: Account | null = session.account;
    if (account === null) return false;
    const result: InventoryResult = addToBag(account.inventory, { uid: newItemUid(), itemId, count });
    if (!result.ok) return false;
    session.account = { ...account, inventory: result.inventory };
    this.sendInventory(session);
    session.zone?.tradeBelongingsChanged(account.playerId);
    this.options.accounts.saveInventory(account.playerId, result.inventory).catch((error: unknown) => {
      console.error(`[${session.connectionId}] falha ao salvar inventário (drop) de ${account.username}:`, error);
    });
    return true;
  }

  /**
   * Entrega os rubis brancos comprados na Loja premium ([JOGO-39]): o produto `upgrade_stone` só soma no contador
   * `premium.upgradeStones`; aqui o contador vira rubis brancos na mochila (os que couberem; a sobra espera a próxima
   * vez, ao entrar ou comprar). Contas antigas com pedras garantidas migram assim no login. Grava Loja e mochila juntos.
   */
  private async deliverWhiteRubies(session: Session): Promise<void> {
    const account: Account | null = session.account;
    if (account === null || account.premium.upgradeStones <= 0) return;
    let inventory: Inventory = account.inventory;
    let left: number = account.premium.upgradeStones;
    while (left > 0) {
      const batch: number = Math.min(left, MAX_STACK);
      const result: InventoryResult = addToBag(inventory, { uid: newItemUid(), itemId: "ruby_white", count: batch });
      if (!result.ok) break;
      inventory = result.inventory;
      left -= batch;
    }
    if (left === account.premium.upgradeStones) return;
    const premium: PremiumState = { ...account.premium, upgradeStones: left };
    session.account = { ...account, inventory, premium };
    this.sendPremium(session);
    this.sendInventory(session);
    await this.options.accounts.savePurchase(account.playerId, premium, inventory).catch((error: unknown) => {
      console.error(`[${session.connectionId}] falha ao entregar rubis brancos de ${account.username}:`, error);
    });
  }

  /** Coleta terminou: põe 1 [itemId] na mochila (completa a pilha), salva e manda o `inventory`. `false` = não coube. */
  private onGathered(session: Session, itemId: string): boolean {
    const account: Account | null = session.account;
    if (account === null) return false;
    const result: InventoryResult = addToBag(account.inventory, { uid: newItemUid(), itemId, count: 1 });
    if (!result.ok) return false;
    session.account = { ...account, inventory: result.inventory };
    this.sendInventory(session);
    session.zone?.tradeBelongingsChanged(account.playerId);
    this.options.accounts.saveInventory(account.playerId, result.inventory).catch((error: unknown) => {
      console.error(`[${session.connectionId}] falha ao salvar inventário (coleta) de ${account.username}:`, error);
    });
    return true;
  }

  /** Mensagens (em português) das recusas de craft. */
  private static readonly CRAFT_MESSAGES: Readonly<Record<CraftFailure | "too_far", ServerText>> = {
    recipe_not_found: say("srv.craft.recipe_not_found"),
    wrong_station: say("srv.craft.wrong_station"),
    invalid_amount: say("srv.invalid_amount"),
    not_enough_materials: say("srv.craft.not_enough_materials"),
    bag_full: say("srv.bag_full"),
    too_far: say("srv.craft.too_far"),
  };

  /** Código do protocolo para cada recusa de craft. */
  private static readonly CRAFT_ERRORS: Readonly<Record<CraftFailure | "too_far", ErrorCode>> = {
    recipe_not_found: ErrorCode.ItemNotFound,
    wrong_station: ErrorCode.TooFar,
    invalid_amount: ErrorCode.InvalidAmount,
    not_enough_materials: ErrorCode.NotEnoughMaterials,
    bag_full: ErrorCode.BagFull,
    too_far: ErrorCode.TooFar,
  };

  /** Craft ([JOGO-34]): perto da estação da receita (Ferreiro = Fornalha, Bancada de alquimia), gasta e cria. */
  private async handleCraft(session: Session, recipeId: string, times: number): Promise<void> {
    const zone: Zone | null = session.zone;
    const account: Account | null = session.account;
    if (account === null || zone === null) return this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
    const station: CraftStation | undefined = getRecipe(recipeId)?.station;
    if (station === undefined) return this.sendError(session, ErrorCode.ItemNotFound, GameServer.CRAFT_MESSAGES.recipe_not_found);
    if (!zone.nearCraftStation(account.playerId, station)) return this.sendError(session, ErrorCode.TooFar, GameServer.CRAFT_MESSAGES.too_far);
    const result: CraftResult = craft(account.inventory, station, recipeId, times);
    if (!result.ok) return this.sendError(session, GameServer.CRAFT_ERRORS[result.reason], GameServer.CRAFT_MESSAGES[result.reason]);
    session.account = { ...account, inventory: result.inventory };
    if (session.socket.readyState === WebSocket.OPEN) {
      session.socket.send(
        encodeServerMessage({
          type: ServerMessageType.CraftResult,
          data: { recipe: result.recipe.id, itemId: result.recipe.output, itemName: itemNameOf(result.recipe.output), made: result.made },
        }),
      );
    }
    this.sendInventory(session);
    zone.tradeBelongingsChanged(account.playerId);
    try {
      await this.options.accounts.saveInventory(account.playerId, result.inventory);
    } catch (error: unknown) {
      console.error(`[${session.connectionId}] falha ao salvar inventário (craft) de ${account.username}:`, error);
    }
    // Primeiro rubi vermelho: passo do tutorial feito ([JOGO-40]); só depois de gravar, o próximo passo mexe no inventário.
    if (result.recipe.output === TUTORIAL_STONE) this.advanceTutorial(session, TutorialStep.Craft);
  }

  /**
   * Beber a poção da carta [card] ([JOGO-34]): precisa ter a poção na mochila; a zona cura e começa a recarga do tipo
   * (vida e mana separadas); aceito, sai 1 da mochila (acabou a poção → a carta fica vazia).
   */
  private async handleConsumableUse(session: Session, card: number): Promise<void> {
    const zone: Zone | null = session.zone;
    const account: Account | null = session.account;
    if (account === null || zone === null) return this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
    const itemId: string | null = consumablesOf(account.inventory)[card] ?? null;
    const effect = itemId === null ? null : getStackable(itemId)?.potion ?? null;
    if (itemId === null || effect === null || countInBag(account.inventory, itemId) === 0) {
      return this.sendError(session, ErrorCode.ItemNotFound, say("srv.potion.none"));
    }
    const drunk = zone.drinkPotion(account.playerId, itemId, effect);
    if (!drunk.ok) {
      if (drunk.reason === "on_cooldown") return this.sendError(session, ErrorCode.OnCooldown, say("srv.potion.cooldown"));
      if (drunk.reason === "already_full") return this.sendError(session, ErrorCode.AlreadyFull, effect.resource === "hp" ? say("srv.potion.hp_full") : say("srv.potion.mana_full"));
      return this.sendError(session, ErrorCode.InvalidTarget, say("srv.potion.cannot_drink"));
    }
    const bag: ItemStack[] = removeFromBag(account.inventory.bag, itemId, 1) ?? [...account.inventory.bag];
    let inventory: Account["inventory"] = { ...account.inventory, bag };
    // Acabou esse tipo: as cartas com ele ficam vazias.
    if (countInBag(inventory, itemId) === 0) inventory = { ...inventory, consumables: consumablesOf(inventory).map((id) => (id === itemId ? null : id)) };
    session.account = { ...account, inventory };
    if (session.socket.readyState === WebSocket.OPEN) {
      session.socket.send(encodeServerMessage({ type: ServerMessageType.ConsumableUsed, data: { card, itemId, resource: effect.resource, cooldown: drunk.cooldown } }));
    }
    this.sendInventory(session);
    zone.tradeBelongingsChanged(account.playerId);
    try {
      await this.options.accounts.saveInventory(account.playerId, inventory);
    } catch (error: unknown) {
      console.error(`[${session.connectionId}] falha ao salvar inventário (poção) de ${account.username}:`, error);
    }
  }

  // --- Mercado ([JOGO-25]) ---

  /** Anúncio visto pelo cliente. */
  /** Mensagens em português para as recusas dos tickets ([SOC-10]). */
  private static readonly TICKET_MESSAGES: Readonly<Record<TicketFailure, ServerText>> = {
    too_many_tickets: say("srv.ticket.too_many", { max: MAX_OPEN_TICKETS }),
    ticket_gone: say("srv.ticket.gone"),
  };

  /**
   * Um ticket como o cliente vê ([SOC-10]). [forStaff] = vai para a equipe (com quem abriu, aparelho, versão, mapa e
   * posição); senão esses campos vão vazios.
   */
  private static ticketView(ticket: Ticket, forStaff: boolean, previousNames: readonly string[] = []): TicketView {
    const c = ticket.context;
    return {
      previousNames: forStaff ? previousNames : [],
      id: ticket.id,
      kind: ticket.kind,
      status: ticket.status,
      title: ticket.title,
      text: ticket.text,
      createdAt: ticket.createdAt,
      closedAt: ticket.closedAt ?? 0,
      reply: ticket.reply ?? "",
      staffName: ticket.staffName ?? "",
      playerName: forStaff ? ticket.playerName : "",
      device: forStaff ? c.device : "",
      platform: forStaff ? c.platform : "",
      pack: forStaff ? c.pack : 0,
      zone: forStaff ? c.zone : "",
      x: forStaff ? Math.round(c.x * 10) / 10 : 0,
      z: forStaff ? Math.round(c.z * 10) / 10 : 0,
    };
  }

  /** Manda os tickets do jogador desta sessão (e marca as respostas como vistas: ele está olhando). */
  private sendTicketList(session: Session): void {
    const account: Account | null = session.account;
    if (account === null || session.socket.readyState !== WebSocket.OPEN) return;
    const now: number = Date.now();
    this.tickets.prune(now);
    this.tickets.takeUnseen(account.playerId);
    const tickets: TicketView[] = this.tickets.mine(account.playerId, now).map((t) => GameServer.ticketView(t, false));
    session.socket.send(
      encodeServerMessage({ type: ServerMessageType.TicketList, data: { tickets, open: this.tickets.openCount(account.playerId), maxOpen: MAX_OPEN_TICKETS } }),
    );
  }

  /**
   * Manda todos os tickets para quem é da equipe, com os nomes antigos de quem abriu ([JOGO-38]: só a equipe vê); os
   * outros recebem `not_staff`.
   */
  private async sendTicketStaffList(session: Session): Promise<void> {
    const account: Account | null = session.account;
    if (account === null || session.socket.readyState !== WebSocket.OPEN) return;
    if (!isTicketStaff(account)) return this.sendError(session, ErrorCode.NotStaff, say("srv.ticket.staff_list_only"));
    const now: number = Date.now();
    this.tickets.prune(now);
    const all: Ticket[] = this.tickets.all(now);
    let histories: ReadonlyMap<string, readonly string[]> = new Map();
    try {
      histories = await this.options.accounts.nameHistoriesOf([...new Set(all.map((t) => t.playerId))]);
    } catch (error: unknown) {
      console.error(`[${session.connectionId}] falha ao ler os nomes antigos dos tickets:`, error);
    }
    const tickets: TicketView[] = all.map((t) => GameServer.ticketView(t, true, histories.get(t.playerId) ?? []));
    if (session.socket.readyState === WebSocket.OPEN) session.socket.send(encodeServerMessage({ type: ServerMessageType.TicketStaffList, data: { tickets } }));
  }

  private sendTicketResult(session: Session, data: TicketResultData): void {
    if (session.socket.readyState === WebSocket.OPEN) session.socket.send(encodeServerMessage({ type: ServerMessageType.TicketResult, data }));
  }

  /**
   * Abre um ticket: limpa título e descrição, anota sozinho o aparelho (dito pelo cliente), a plataforma e versão do
   * pacote, o mapa e a posição, e confere o limite de abertos.
   */
  private handleTicketCreate(session: Session, data: TicketCreateData): void {
    const account: Account | null = session.account;
    if (account === null) return this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first"));
    const title: string | null = cleanTicketText(data.title, TICKET_TITLE_MAX, false);
    const text: string | null = cleanTicketText(data.text, TICKET_TEXT_MAX, true);
    if (title === null) return this.sendError(session, ErrorCode.InvalidTicket, say("srv.ticket.invalid_title", { max: TICKET_TITLE_MAX }));
    if (text === null) return this.sendError(session, ErrorCode.InvalidTicket, say("srv.ticket.invalid_text", { max: TICKET_TEXT_MAX }));
    const position: { readonly x: number; readonly z: number } | undefined = session.zone?.positionOf(account.playerId);
    const created: Ticket | TicketFailure = this.tickets.create(
      account.playerId,
      account.username,
      data.kind,
      title,
      text,
      {
        device: cleanTicketText(data.device, TICKET_DEVICE_MAX, false) ?? "",
        platform: session.client?.platform ?? "",
        pack: session.client?.pack ?? 0,
        zone: session.zone?.config.id ?? "",
        x: position?.x ?? 0,
        z: position?.z ?? 0,
      },
      Date.now(),
    );
    if (typeof created === "string") {
      return this.sendError(session, ErrorCode.TooManyTickets, GameServer.TICKET_MESSAGES[created]);
    }
    this.log(`[tickets] ${account.username} abriu ${created.kind} "${created.title}" (${created.id})`);
    this.sendTicketResult(session, { action: "create", title: created.title });
    this.sendTicketList(session);
  }

  /**
   * Equipe atende o ticket [ticketId]: [reply] `null` = marca "Em andamento"; com texto = fecha com essa resposta final
   * e avisa o dono (se estiver online; senão, ao entrar).
   */
  private handleTicketStaff(session: Session, ticketId: string, reply: string | null): void {
    const account: Account | null = session.account;
    if (account === null) return this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first"));
    if (!isTicketStaff(account)) return this.sendError(session, ErrorCode.NotStaff, say("srv.ticket.staff_answer_only"));
    const now: number = Date.now();
    let result: Ticket | TicketFailure;
    if (reply === null) {
      result = this.tickets.markInProgress(ticketId, now);
    } else {
      const clean: string | null = cleanTicketText(reply, TICKET_TEXT_MAX, true);
      if (clean === null) return this.sendError(session, ErrorCode.InvalidTicket, say("srv.ticket.invalid_reply", { max: TICKET_TEXT_MAX }));
      result = this.tickets.close(ticketId, clean, account.username, now);
    }
    if (typeof result === "string") return this.sendError(session, ErrorCode.TicketGone, GameServer.TICKET_MESSAGES[result]);
    this.log(`[tickets] ${account.username} ${reply === null ? "pegou" : "fechou"} "${result.title}" (${result.id})`);
    this.sendTicketResult(session, { action: reply === null ? "progress" : "close", title: result.title });
    void this.sendTicketStaffList(session);
    if (reply === null) return;
    // Dono online: aviso na hora (marca como visto); offline: avisa quando entrar (auth).
    const owner: Session | undefined = this.online.get(result.playerId);
    if (owner !== undefined && owner.socket.readyState === WebSocket.OPEN) {
      this.tickets.takeUnseen(result.playerId);
      this.sendTo(result.playerId, { type: ServerMessageType.TicketAnswered, data: { ticketId: result.id, title: result.title } });
      if (owner !== session) this.sendTicketList(owner);
    }
  }

  private static listingView(listing: Listing, nowMs: number): MarketListingView | null {
    const item: ItemView | null = itemView(listing.item);
    if (item === null) return null;
    const status = listingStatus(listing, nowMs);
    return {
      id: listing.id, item, price: listing.price, fee: listing.fee, sellerName: listing.sellerName, status,
      expiresIn: status === "active" ? Math.ceil((listing.expiresAt - nowMs) / 1000) : 0,
      buyerName: listing.buyerName,
    };
  }

  private sendMarketPage(session: Session, query: string, slot: EquipSlotName | null, sort: "price" | "new", page: number): void {
    if (session.account === null || session.socket.readyState !== WebSocket.OPEN) return;
    const now: number = Date.now();
    const found = this.market.search(query, slot, sort, page, now);
    const listings: MarketListingView[] = found.listings.flatMap((l) => GameServer.listingView(l, now) ?? []);
    session.socket.send(encodeServerMessage({ type: ServerMessageType.MarketPage, data: { listings, total: found.total, page, pageSize: MARKET_PAGE_SIZE } }));
  }

  private sendMarketMine(session: Session): void {
    if (session.account === null || session.socket.readyState !== WebSocket.OPEN) return;
    const now: number = Date.now();
    this.market.prune(now);
    const listings: MarketListingView[] = this.market.mine(session.account.playerId, now).flatMap((l) => GameServer.listingView(l, now) ?? []);
    session.socket.send(encodeServerMessage({ type: ServerMessageType.MarketMineList, data: { listings, maxListings: GameServer.maxListings(session.account) } }));
  }

  private sendMarketSold(playerId: string, sale: Listing): void {
    this.sendTo(playerId, {
      type: ServerMessageType.MarketSold,
      data: { ...GameServer.listingRef(sale.item), price: sale.price, buyerName: sale.buyerName ?? "" },
    });
  }

  /** Sessão na zona e perto do Mercador; senão manda o erro e devolve `null`. */
  private marketContext(session: Session): { readonly account: Account; readonly zone: Zone } | null {
    const account: Account | null = session.account;
    const zone: Zone | null = session.zone;
    if (account === null || zone === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
      return null;
    }
    if (!zone.nearMarket(account.playerId)) {
      this.sendError(session, ErrorCode.TooFar, say("srv.market.too_far"));
      return null;
    }
    return { account, zone };
  }

  /** Grava o inventário novo na sessão e no banco e manda ao cliente (Mercado: só a mochila muda). */
  private async saveBag(session: Session, inventory: Account["inventory"], zone: Zone): Promise<void> {
    const account: Account | null = session.account;
    if (account === null) return;
    session.account = { ...account, inventory };
    try {
      await this.options.accounts.saveInventory(account.playerId, inventory);
    } catch (error: unknown) {
      console.error(`[${session.connectionId}] falha ao salvar inventário (mercado) de ${account.username}:`, error);
    }
    this.sendInventory(session);
    zone.tradeBelongingsChanged(account.playerId);
  }

  private sendMarketResult(session: Session, data: MarketResultData): void {
    if (session.socket.readyState === WebSocket.OPEN) session.socket.send(encodeServerMessage({ type: ServerMessageType.MarketResult, data }));
  }

  /**
   * Anunciar: item da MOCHILA (vestido não), preço válido, abaixo do limite de anúncios e com moedas para a taxa de 5%
   * (paga agora). O item sai da mochila e fica com o mercado.
   */
  private async handleMarketSell(session: Session, uid: string, price: number): Promise<void> {
    const context = this.marketContext(session);
    if (context === null) return;
    const { account, zone } = context;
    const me: string = account.playerId;
    if (!isValidPrice(price)) return this.sendError(session, ErrorCode.InvalidPrice, say("srv.market.invalid_price"));
    const index: number = account.inventory.bag.findIndex((stack) => stack.uid === uid);
    const stack = account.inventory.bag[index];
    if (stack === undefined) {
      const worn: boolean = Object.values(account.inventory.equipped).some((item) => item?.uid === uid);
      return worn ? this.sendError(session, ErrorCode.ItemEquipped, say("srv.market.item_equipped")) : this.sendError(session, ErrorCode.ItemNotFound, say("srv.item_not_in_bag"));
    }
    const limit: number = GameServer.maxListings(account);
    if (this.market.openCount(me) >= limit) return this.sendError(session, ErrorCode.TooManyListings, say("srv.market.too_many", { max: limit }));
    const fee: number = listingFee(price);
    if (!zone.spendGold(me, fee)) return this.sendError(session, ErrorCode.NotEnoughGold, say("srv.market.fee", { cost: fee }));
    const created: Listing | MarketFailure = this.market.create(me, account.username, stack, price, fee, Date.now(), limit);
    if (typeof created === "string") {
      zone.addGold(me, fee);
      return this.sendError(session, ErrorCode.TooManyListings, say("srv.market.too_many", { max: limit }));
    }
    // O spendGold trocou as moedas na sessão (onProgress): lê a conta de novo.
    const fresh: Account = session.account ?? account;
    await this.saveBag(session, { ...fresh.inventory, bag: fresh.inventory.bag.filter((item) => item.uid !== uid) }, zone);
    this.sendMarketResult(session, { action: "sell", ...GameServer.listingRef(stack), price, gold: fee });
    this.sendMarketMine(session);
  }

  /**
   * Comprar: anúncio ativo de outro jogador, espaço na mochila e moedas. Tudo síncrono até marcar como vendido (dois
   * compradores ao mesmo tempo → só um leva). As moedas vão para o vendedor: pela zona se está online, direto no banco
   * se não (o aviso chega quando ele entrar).
   */
  private async handleMarketBuy(session: Session, listingId: string): Promise<void> {
    const context = this.marketContext(session);
    if (context === null) return;
    const { account, zone } = context;
    const me: string = account.playerId;
    const listing: Listing | undefined = this.market.get(listingId);
    if (listing === undefined || listingStatus(listing, Date.now()) !== "active") return this.sendError(session, ErrorCode.ListingGone, say("srv.market.listing_gone"));
    if (listing.sellerId === me) return this.sendError(session, ErrorCode.OwnListing, say("srv.market.own_listing"));
    if (mergeIntoBag(account.inventory.bag, [listing.item], bagCapacityOf(account.inventory)) === null) return this.sendError(session, ErrorCode.BagFull, say("srv.bag_full"));
    if (zone.goldOf(me) < listing.price) return this.sendError(session, ErrorCode.NotEnoughGold, say("srv.not_enough_gold"));
    const sold: Listing | MarketFailure = this.market.buy(listingId, me, account.username, Date.now());
    if (typeof sold === "string") return this.sendError(session, ErrorCode.ListingGone, say("srv.market.listing_gone"));
    zone.spendGold(me, sold.price);
    const sellerZone: Zone | undefined = this.zoneOfPlayer(sold.sellerId);
    if (sellerZone !== undefined && sellerZone.addGold(sold.sellerId, sold.price)) {
      this.market.takeUnnotifiedSales(sold.sellerId);
      this.sendMarketSold(sold.sellerId, sold);
      const sellerSession: Session | undefined = this.online.get(sold.sellerId);
      if (sellerSession !== undefined) this.sendMarketMine(sellerSession);
    } else if (!this.creditOnlineAccount(sold.sellerId, sold.price)) {
      this.options.accounts.addGold(sold.sellerId, sold.price).catch((error: unknown) => console.error(`[mercado] falha ao pagar ${sold.sellerId}:`, error));
    } else {
      this.market.takeUnnotifiedSales(sold.sellerId);
      this.sendMarketSold(sold.sellerId, sold);
    }
    const fresh: Account = session.account ?? account;
    await this.saveBag(session, { ...fresh.inventory, bag: mergeIntoBag(fresh.inventory.bag, [sold.item], bagCapacityOf(fresh.inventory)) ?? [...fresh.inventory.bag, sold.item] }, zone);
    this.sendMarketResult(session, { action: "buy", ...GameServer.listingRef(sold.item), price: sold.price, gold: sold.price });
  }

  /** Cancelar (ativo) ou retirar (vencido) o seu anúncio: o item volta para a mochila e a taxa volta (decisão do dono). */
  private async handleMarketCancel(session: Session, listingId: string): Promise<void> {
    const context = this.marketContext(session);
    if (context === null) return;
    const { account, zone } = context;
    const found: Listing | MarketFailure = this.market.canWithdraw(listingId, account.playerId);
    if (typeof found === "string") return this.sendError(session, ErrorCode.ListingGone, say("srv.market.listing_missing"));
    if (mergeIntoBag(account.inventory.bag, [found.item], bagCapacityOf(account.inventory)) === null) return this.sendError(session, ErrorCode.BagFull, say("srv.market.bag_full_return"));
    this.market.withdraw(listingId);
    zone.addGold(account.playerId, found.fee);
    const fresh: Account = session.account ?? account;
    await this.saveBag(session, { ...fresh.inventory, bag: mergeIntoBag(fresh.inventory.bag, [found.item], bagCapacityOf(fresh.inventory)) ?? [...fresh.inventory.bag, found.item] }, zone);
    this.sendMarketResult(session, { action: "cancel", ...GameServer.listingRef(found.item), price: found.price, gold: found.fee });
    this.sendMarketMine(session);
  }

  /**
   * Chat ([SOC-09]): limpa o texto, acha quem recebe pelo canal e passa no anti-spam (só conta mensagem que tinha para
   * quem ir). Geral = quem está na mesma zona; Grupo = o grupo (zona); Guilda = membros online em qualquer zona;
   * Privado = um jogador pelo nome (fake "aceita" responde com eco, [SOC-01]); Global = todos online numa zona.
   * Quem mandou recebe a própria mensagem (a mesma `chat`), e é assim que ela aparece na tela dele.
   */
  private handleChat(session: Session, data: ChatSendData): void {
    const account: Account | null = session.account;
    const zone: Zone | null = session.zone;
    if (account === null || zone === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
      return;
    }
    const me: string = account.playerId;
    // Comandos do admin ([JOGO-29] castelo, [JOGO-41] give/upgrade): não viram mensagem de chat.
    if (account.admin && /^\/(castelo|give|upgrade)(\s|$)/i.test(data.text.trim())) {
      const command: string = data.text.trim();
      if (/^\/castelo/i.test(command)) this.adminCastleCommand(session, command);
      else void this.adminItemCommand(session, command);
      return;
    }
    const refuse = (reason: ChatRefusedReason, seconds: number = 0): void => {
      if (session.socket.readyState === WebSocket.OPEN) {
        session.socket.send(encodeServerMessage({ type: ServerMessageType.ChatRefused, data: { channel: data.channel, reason, seconds } }));
      }
    };
    const text: string | null = cleanChatText(data.text);
    if (text === null) return refuse("invalid");

    let recipients: string[] = [];
    let to: string | null = null;
    let fakeEcho: { readonly id: string; readonly name: string } | null = null;
    switch (data.channel) {
      case "zone":
        recipients = [...this.online.values()].filter((other) => other.zone === zone && other.account !== null).map((other) => other.account?.playerId ?? "");
        break;
      case "group":
        // Na arena o Grupo é o canal do time ([JOGO-28]).
        recipients =
          session.arena !== null
            ? session.arena.members().filter((m) => m.team === session.arena?.teamOf(me) && !m.abandoned).map((m) => m.id)
            : [...zone.groupMembersOf(me)];
        if (recipients.length === 0) return refuse("not_in_group");
        break;
      case "guild": {
        const guild = this.guilds.guildOf(me);
        if (guild === null) return refuse("not_in_guild");
        recipients = (this.guilds.get(guild.id)?.members ?? []).map((member) => member.id);
        break;
      }
      case "private": {
        const wanted: string = (data.to ?? "").trim().toLowerCase();
        const target: Session | undefined = [...this.online.values()].find((other) => other.account?.username.toLowerCase() === wanted && other.zone !== null);
        if (target?.account !== undefined && target.account !== null && target.account.playerId !== me) {
          recipients = [me, target.account.playerId];
          to = target.account.username;
          break;
        }
        // Fake de teste ([SOC-01]): "aceita" responde com eco; o outro só recebe calado.
        for (const candidate of this.zones.values()) {
          for (const id of candidate.fakeIds()) {
            const name: string | undefined = candidate.fakeName(id);
            if (name !== undefined && name.toLowerCase() === wanted) {
              to = name;
              recipients = [me];
              if (candidate.autoReplyOf(id) === "accept") fakeEcho = { id, name };
            }
          }
        }
        if (to === null) return refuse("player_not_found");
        break;
      }
      case "global":
        recipients = [...this.online.values()].filter((other) => other.zone !== null && other.account !== null).map((other) => other.account?.playerId ?? "");
        break;
    }

    const check: ChatCheck = this.chatLimiter.check(me, data.channel, text, Date.now());
    if (!check.ok) return refuse(check.reason, check.seconds);
    const message: ServerMessage = {
      type: ServerMessageType.Chat,
      // Nível real (na arena todos estão no 20, [JOGO-28]).
      data: { channel: data.channel, fromId: me, from: account.username, level: session.arena !== null ? account.progress.level : (zone.levelOf(me) ?? 0), guildTag: this.guilds.guildOf(me)?.tag ?? null, text, to },
    };
    for (const id of new Set([me, ...recipients])) this.sendTo(id, message);
    if (fakeEcho !== null) {
      this.sendTo(me, {
        type: ServerMessageType.Chat,
        data: { channel: "private", fromId: fakeEcho.id, from: fakeEcho.name, level: zone.levelOf(fakeEcho.id) ?? 0, guildTag: null, text: `Você disse: ${text}`, to: account.username },
      });
    }
  }

  /**
   * Armazém ([JOGO-26]): a zona confere a distância do baú e, na compra de aba, as moedas (`Zone.storageAction`);
   * aqui salva o inventário (mochila + armazém juntos) e manda o `inventory` novo. Nada vestido muda.
   */
  private async handleStorage(session: Session, action: "put" | "take" | "buyTab", uid: string): Promise<void> {
    const zone: Zone | null = session.zone;
    if (session.account === null || zone === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
      return;
    }
    const playerId: string = session.account.playerId;
    const result = zone.storageAction(playerId, session.account.inventory, action, uid, bonusStorageTabs(session.account.premium, Date.now()));
    if (!result.ok) {
      this.sendError(session, GameServer.STORAGE_ERRORS[result.reason], GameServer.STORAGE_MESSAGES[result.reason]);
      return;
    }
    // O onProgress da zona pode ter trocado as moedas na sessão: lê a conta de novo antes de mexer nela.
    const account: Account | null = session.account;
    if (account === null) return;
    session.account = { ...account, inventory: result.inventory };
    try {
      await this.options.accounts.saveInventory(playerId, result.inventory);
    } catch (error: unknown) {
      console.error(`[${session.connectionId}] falha ao salvar inventário (armazém) de ${account.username}:`, error);
    }
    this.sendInventory(session);
    zone.tradeBelongingsChanged(playerId);
  }

  /** Código do protocolo para cada recusa do Armazém. */
  private static readonly STORAGE_ERRORS: Readonly<Record<StorageFailure | "too_far", ErrorCode>> = {
    item_not_found: ErrorCode.ItemNotFound,
    item_equipped: ErrorCode.ItemEquipped,
    storage_full: ErrorCode.StorageFull,
    bag_full: ErrorCode.BagFull,
    not_enough_gold: ErrorCode.NotEnoughGold,
    too_far: ErrorCode.TooFar,
  };

  /** Mensagens (em português) das recusas do Armazém. */
  private static readonly STORAGE_MESSAGES: Readonly<Record<StorageFailure | "too_far", ServerText>> = {
    item_not_found: say("srv.storage.item_not_found"),
    item_equipped: say("srv.storage.item_equipped"),
    storage_full: say("srv.storage.full"),
    bag_full: say("srv.bag_full"),
    not_enough_gold: say("srv.not_enough_gold"),
    too_far: say("srv.storage.too_far"),
  };

  /** Nome do item de um anúncio para os avisos do Mercado: "Poção de vida x20" numa pilha ([JOGO-34]). */
  private static listingName(stack: ItemStack): string {
    const count: number = stackCount(stack);
    return count > 1 ? `${itemNameOf(stack.itemId)} x${count}` : itemNameOf(stack.itemId);
  }

  /** O item de um aviso do Mercado: id e quantidade (o cliente traduz) e o nome em português de reserva. */
  private static listingRef(stack: ItemStack): MarketItemRef {
    return { itemId: stack.itemId, count: stackCount(stack), itemName: GameServer.listingName(stack) };
  }

  /** Código do protocolo para cada recusa da Loja do Ferreiro. */
  private static readonly SHOP_ERRORS: Readonly<Record<ShopFailure | "too_far", ErrorCode>> = {
    item_not_found: ErrorCode.ItemNotFound,
    not_enough_gold: ErrorCode.NotEnoughGold,
    bag_full: ErrorCode.BagFull,
    item_equipped: ErrorCode.ItemEquipped,
    not_sellable: ErrorCode.NotSellable,
    too_far: ErrorCode.TooFar,
  };

  /** Mensagens (em português) das recusas da Loja do Ferreiro. */
  private static readonly SHOP_MESSAGES: Readonly<Record<ShopFailure | "too_far", ServerText>> = {
    item_not_found: say("srv.shop.item_not_found"),
    not_enough_gold: say("srv.not_enough_gold"),
    bag_full: say("srv.bag_full"),
    item_equipped: say("srv.shop.item_equipped"),
    not_sellable: say("srv.shop.not_sellable"),
    too_far: say("srv.near_blacksmith"),
  };

  /** Pontos que o item `uid` tinha em `attribute` (antes da melhoria). */
  private static pointsBefore(inventory: Account["inventory"], uid: string, attribute: AttributeId): number {
    const stacks = [...Object.values(inventory.equipped), ...inventory.bag];
    return stacks.find((stack) => stack !== null && stack.uid === uid)?.attrs?.[attribute] ?? 0;
  }

  /** Código do protocolo para cada recusa do ferreiro. */
  /**
   * Morte ([JOGO-21]): a zona já tirou moedas/XP. Aqui sorteia uma peça vestida (a roleta); se quebrou ({@link
   * ITEM_BREAK_CHANCE}), ela some do inventário (salva e manda o `inventory`). Depois manda o `death_report`.
   */
  private async handleDeath(session: Session, info: DeathInfo): Promise<void> {
    const account: Account | null = session.account;
    if (account === null) return;
    const before = account.inventory;
    const equipped: DeathItemView[] = [];
    for (const slot of EQUIP_SLOTS) {
      const stack: ItemStack | null = before.equipped[slot];
      const view: ItemView | null = stack === null ? null : itemView(stack);
      if (view !== null) equipped.push({ slot, item: view });
    }
    const rolled: ItemRoll = rollDeathItem(before, Math.random);
    // Proteção da roleta (Loja premium, [JOGO-27]): com peça sorteada, gasta uma e a peça não quebra.
    const spent: PremiumState | null = rolled.slot === null ? null : useDeathProtection(account.premium);
    if (spent !== null) await this.setPremium(session, spent);
    const roll: ItemRoll = spent === null ? rolled : { slot: rolled.slot, broken: false };
    const broken: EquipSlot | null = roll.broken ? roll.slot : null;
    if (broken !== null) {
      this.log(`[morte] ${account.username} perdeu ${before.equipped[broken]?.itemId ?? "?"} (quebrou)`);
      await this.changeInventory(session, (inventory) => ({ ok: true, inventory: breakEquipped(inventory, broken) }));
    }
    if (session.socket.readyState !== WebSocket.OPEN) return;
    session.socket.send(
      encodeServerMessage({
        type: ServerMessageType.DeathReport,
        data: {
          killer: info.killer,
          killerKind: info.killerKind,
          goldLost: info.goldLost,
          xpLost: info.xpLost,
          levelsLost: info.levelsLost,
          equipped,
          pickedSlot: roll.slot,
          broken: roll.broken,
          protected: spent !== null,
          autoRespawnSeconds: PLAYER_RESPAWN_SECONDS,
        },
      }),
    );
  }

  /**
   * Fusão no ferreiro ([JOGO-20]): perto dele, funde o item igual da mochila no escolhido. Aceita → atualiza a zona
   * (atributos/aparência), salva, manda `fuse_result` e o `inventory`.
   */
  private async handleFuse(session: Session, targetUid: string, materialUids: readonly string[]): Promise<void> {
    const account: Account | null = session.account;
    const zone: Zone | null = session.zone;
    if (account === null || zone === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
      return;
    }
    const result = zone.fuseItem(account.playerId, account.inventory, targetUid, materialUids);
    if (!result.ok) {
      this.sendError(session, GameServer.FUSE_ERRORS[result.reason], GameServer.FUSE_MESSAGES[result.reason]);
      return;
    }
    await this.changeInventory(session, () => ({ ok: true, inventory: result.inventory }));
    if (session.socket.readyState === WebSocket.OPEN) {
      const level: number = result.stack.level ?? 0;
      session.socket.send(
        encodeServerMessage({
          type: ServerMessageType.FuseResult,
          data: { uid: targetUid, levelsGained: result.levelsGained, xpGained: result.xpGained, level, xp: result.stack.xp ?? 0, xpNext: levelXp(level) },
        }),
      );
    }
  }

  private static readonly FUSE_ERRORS: Readonly<Record<FusionFailure | "too_far", ErrorCode>> = {
    item_not_found: ErrorCode.ItemNotFound,
    not_same_item: ErrorCode.NotSameItem,
    material_equipped: ErrorCode.MaterialEquipped,
    too_far: ErrorCode.TooFar,
  };

  /** Mensagens (em português) das recusas da fusão. */
  private static readonly FUSE_MESSAGES: Readonly<Record<FusionFailure | "too_far", ServerText>> = {
    item_not_found: say("srv.item_not_yours"),
    not_same_item: say("srv.fuse.not_same_item"),
    material_equipped: say("srv.fuse.material_equipped"),
    too_far: say("srv.near_blacksmith"),
  };

  /** Abrir o baú ([JOGO-19]): manda o que sobrou para o jogador (ou a recusa). */
  private handleChestOpen(session: Session, chestId: string): void {
    if (session.account === null || session.zone === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
      return;
    }
    const loot: readonly LootEntry[] | ChestFailure = session.zone.chestLoot(session.account.playerId, chestId);
    if (typeof loot === "string") {
      this.sendError(session, GameServer.CHEST_ERRORS[loot], GameServer.CHEST_MESSAGES[loot]);
      return;
    }
    this.sendChestLoot(session, chestId, loot);
  }

  /**
   * Pegar do baú ([JOGO-19]): moedas a zona soma (vêm no `me`); item vai para o fim da mochila (salva e manda o
   * `inventory`). Mochila cheia recusa antes de tirar do baú. Depois manda o baú atualizado.
   */
  private async handleChestTake(session: Session, chestId: string, lootId: string): Promise<void> {
    const account: Account | null = session.account;
    const zone: Zone | null = session.zone;
    if (account === null || zone === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
      return;
    }
    const taken: TakenLoot | ChestFailure = zone.takeLoot(account.playerId, chestId, lootId, account.inventory.bag.length < bagCapacityOf(account.inventory));
    if (typeof taken === "string") {
      this.sendError(session, GameServer.CHEST_ERRORS[taken], GameServer.CHEST_MESSAGES[taken]);
      return;
    }
    if (taken.kind === "item") {
      const stack: ItemStack = taken.stack;
      await this.changeInventory(session, (inventory) => addToBag(inventory, stack));
    }
    const left: readonly LootEntry[] | ChestFailure = zone.chestLoot(account.playerId, chestId);
    this.sendChestLoot(session, chestId, typeof left === "string" ? [] : left);
  }

  /**
   * "Pegar tudo" do baú ([JOGO-19], 2026-12-09): moedas sempre; itens na ordem do baú enquanto houver espaço na
   * mochila (o que não couber fica no baú e vem um `bag_full` só). Salva a mochila uma vez e manda o baú atualizado.
   */
  private async handleChestTakeAll(session: Session, chestId: string): Promise<void> {
    const account: Account | null = session.account;
    const zone: Zone | null = session.zone;
    if (account === null || zone === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.join_first"));
      return;
    }
    const loot: readonly LootEntry[] | ChestFailure = zone.chestLoot(account.playerId, chestId);
    if (typeof loot === "string") {
      this.sendError(session, GameServer.CHEST_ERRORS[loot], GameServer.CHEST_MESSAGES[loot]);
      return;
    }
    const stacks: ItemStack[] = [];
    let leftBehind: boolean = false;
    for (const entry of [...loot]) {
      const hasRoom: boolean = account.inventory.bag.length + stacks.length < bagCapacityOf(account.inventory);
      const taken: TakenLoot | ChestFailure = zone.takeLoot(account.playerId, chestId, entry.lootId, hasRoom);
      if (taken === "bag_full") {
        leftBehind = true;
        continue;
      }
      if (typeof taken === "string") break;
      if (taken.kind === "item") stacks.push(taken.stack);
    }
    if (stacks.length > 0) {
      await this.changeInventory(session, (inventory) => {
        let current: Account["inventory"] = inventory;
        for (const stack of stacks) {
          const result: InventoryResult = addToBag(current, stack);
          if (!result.ok) return result;
          current = result.inventory;
        }
        return { ok: true, inventory: current };
      });
    }
    if (leftBehind) this.sendError(session, ErrorCode.BagFull, GameServer.CHEST_MESSAGES.bag_full);
    const left: readonly LootEntry[] | ChestFailure = zone.chestLoot(account.playerId, chestId);
    this.sendChestLoot(session, chestId, typeof left === "string" ? [] : left);
  }

  private sendChestLoot(session: Session, chestId: string, entries: readonly LootEntry[]): void {
    if (session.socket.readyState !== WebSocket.OPEN) return;
    session.socket.send(encodeServerMessage({ type: ServerMessageType.ChestLoot, data: { chestId, entries: lootViews(entries) } }));
  }

  private static readonly CHEST_ERRORS: Readonly<Record<ChestFailure, ErrorCode>> = {
    chest_not_found: ErrorCode.ChestNotFound,
    chest_closed: ErrorCode.ChestClosed,
    too_far: ErrorCode.TooFar,
    loot_not_found: ErrorCode.LootNotFound,
    bag_full: ErrorCode.BagFull,
  };

  /** Mensagens (em português) das recusas do baú. */
  private static readonly CHEST_MESSAGES: Readonly<Record<ChestFailure, ServerText>> = {
    chest_not_found: say("srv.chest.not_found"),
    chest_closed: say("srv.chest.closed"),
    too_far: say("srv.chest.too_far"),
    loot_not_found: say("srv.chest.loot_gone"),
    bag_full: say("srv.chest.bag_full"),
  };

  private static readonly UPGRADE_ERRORS: Readonly<Record<UpgradeFailure | "too_far", ErrorCode>> = {
    item_not_found: ErrorCode.ItemNotFound,
    invalid_attribute: ErrorCode.InvalidAttribute,
    not_enough_gold: ErrorCode.NotEnoughGold,
    invalid_stone: ErrorCode.ItemNotFound,
    no_stone: ErrorCode.NoUpgradeStone,
    too_far: ErrorCode.TooFar,
  };

  /** Mensagens (em português) das recusas do ferreiro. */
  private static readonly UPGRADE_MESSAGES: Readonly<Record<UpgradeFailure | "too_far", ServerText>> = {
    item_not_found: say("srv.item_not_yours"),
    invalid_attribute: say("srv.upgrade.invalid_attribute"),
    not_enough_gold: say("srv.not_enough_gold"),
    invalid_stone: say("srv.upgrade.invalid_stone"),
    no_stone: say("srv.upgrade.no_stone"),
    too_far: say("srv.near_blacksmith"),
  };

  /** Código do protocolo para cada recusa de `cast` (mesmos nomes). */
  private static readonly CAST_ERRORS: Readonly<Record<CastFailure, ErrorCode>> = {
    busy: ErrorCode.Busy,
    ability_not_equipped: ErrorCode.AbilityNotEquipped,
    ability_unavailable: ErrorCode.AbilityUnavailable,
    on_cooldown: ErrorCode.OnCooldown,
    not_enough_mana: ErrorCode.NotEnoughMana,
    invalid_target: ErrorCode.InvalidTarget,
    out_of_range: ErrorCode.OutOfRange,
  };

  /** Mensagens (em português) das recusas de inventário. */
  private static readonly INVENTORY_MESSAGES: Readonly<Record<InventoryFailure, ServerText>> = {
    item_not_found: say("srv.item_not_in_bag"),
    bag_full: say("srv.bag_full"),
    slot_empty: say("srv.inventory.slot_empty"),
    invalid_amount: say("srv.invalid_amount"),
  };

  private static inventoryError(reason: InventoryFailure): ErrorCode {
    switch (reason) {
      case "item_not_found":
        return ErrorCode.ItemNotFound;
      case "bag_full":
        return ErrorCode.BagFull;
      case "slot_empty":
        return ErrorCode.SlotEmpty;
      case "invalid_amount":
        return ErrorCode.InvalidAmount;
    }
  }

  /** O nome de slot do protocolo é o mesmo do catálogo (checado em compilação por esta função). */
  private static slotOf(slot: EquipSlotName): EquipSlot {
    return slot;
  }

  /** Encerra a sessão deste aparelho (o token deixa de valer) e fecha a conexão normalmente. */
  private async handleLogout(session: Session): Promise<void> {
    // Sair da conta no meio da partida = abandono ([JOGO-28]).
    if (session.account !== null) this.colosseum.leaveMatch(session.account.playerId, "logout");
    const token: string | null = session.sessionToken;
    if (token !== null) {
      try {
        await this.options.accounts.logout(token);
      } catch (error: unknown) {
        console.error(`[${session.connectionId}] falha no logout:`, error);
      }
    }
    session.socket.close(CloseCode.Normal, "logout");
  }

  /**
   * Escolha do corpo do personagem (uma vez só, antes do primeiro `join`) e da arma inicial (`weapon`, já validada
   * pelo protocolo: uma das `STARTER_WEAPONS`; chega vestida, [CLI-09]). Salva no banco e responde `body_chosen`;
   * conta que já escolheu recebe `body_already_chosen` (e não ganha arma). Ver mmo-docs [INFRA-07].
   */
  private async handleChooseBody(session: Session, body: BodyType, weapon: string | null): Promise<void> {
    const account: Account | null = session.account;
    if (account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first"));
      return;
    }
    if (account.body !== null) {
      this.sendError(session, ErrorCode.BodyAlreadyChosen, say("srv.body.already_chosen"));
      return;
    }
    // Mão já ocupada (conta antiga que ainda não tinha corpo): não sobrescreve o item que ela tem.
    const hand: ItemStack | null =
      weapon === null || account.inventory.equipped.hand !== null ? null : { uid: newItemUid(), itemId: weapon };
    let saved: boolean;
    try {
      saved = await this.options.accounts.chooseBody(account.playerId, body, hand);
    } catch (error: unknown) {
      console.error(`[${session.connectionId}] falha ao salvar o corpo de ${account.username}:`, error);
      this.reject(session, ErrorCode.ServerError, say("srv.server_error"));
      return;
    }
    if (!saved) {
      this.sendError(session, ErrorCode.BodyAlreadyChosen, say("srv.body.already_chosen"));
      return;
    }
    const inventory: Account["inventory"] =
      hand === null ? account.inventory : { ...account.inventory, equipped: { ...account.inventory.equipped, hand } };
    session.account = { ...account, body, inventory };
    if (session.socket.readyState === WebSocket.OPEN) {
      session.socket.send(encodeServerMessage({ type: ServerMessageType.BodyChosen, data: { body } }));
    }
    // O inventário mandado no auth_ok ainda vinha sem a arma: manda o novo (Inventário e cartas da HUD).
    if (hand !== null) this.sendInventory(session);
    this.log(`[auth] ${account.username} escolheu o corpo ${body} e a arma ${weapon ?? "nenhuma"}`);
  }

  private async handleJoin(session: Session, data: JoinData): Promise<void> {
    const account: Account | null = session.account;
    if (account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first"));
      return;
    }
    if (account.body === null) {
      this.sendError(session, ErrorCode.BodyNotChosen, say("srv.body.not_chosen"));
      return;
    }
    if (session.zone !== null) {
      this.sendError(session, ErrorCode.AlreadyJoined, say("srv.zone.already_joined"));
      return;
    }
    // No meio de uma partida do Coliseu ([JOGO-28]): o `join` volta para a arena dele (reconexão).
    const match: ArenaMatch | undefined = this.colosseum.reconnect(account.playerId, GameServer.senderOf(session));
    if (match !== undefined) {
      this.attachArena(session, match);
      return;
    }
    // No meio de uma partida da Horda ([JOGO-42]): o `join` volta para a arena dela (o corpo continua lá).
    const hordeMatch: HordeMatch | undefined = this.horde.reconnect(account.playerId, GameServer.senderOf(session));
    if (hordeMatch !== undefined) {
      this.attachHorde(session, hordeMatch);
      return;
    }
    // As arenas não estão na lista de zonas: o `join` comum nunca entra numa. Saiu do jogo num mapa ([MUN-06]): volta
    // para ele (a posição salva é de lá); senão a zona pedida (o cliente pede o lobby).
    const saved: Zone | undefined = account.lastPosition === null ? undefined : this.zones.get(account.lastPosition.zone);
    const zone: Zone | undefined = saved ?? this.zones.get(data.zone);
    if (zone === undefined) {
      this.reject(session, ErrorCode.UnknownZone, say("srv.zone.unknown", { zone: data.zone }));
      return;
    }
    this.enterZone(session, account, zone);
  }

  /** Mensagens do castelo e da bolsa ([JOGO-29]): a zona decide; a recusa vira erro com a frase do motivo. */
  private handleCastleMessage(
    session: Session,
    type:
      | typeof ClientMessageType.CastleCapture
      | typeof ClientMessageType.CastleCaptureCancel
      | typeof ClientMessageType.CastleTakeBag
      | typeof ClientMessageType.BagPickup
      | typeof ClientMessageType.BagPickupCancel,
  ): void {
    const zone: Zone | null = session.zone;
    if (zone === null || session.account === null || session.arena !== null) return;
    const playerId: string = session.account.playerId;
    switch (type) {
      case ClientMessageType.CastleCaptureCancel:
        zone.castleCaptureCancel(playerId);
        return;
      case ClientMessageType.BagPickupCancel:
        zone.bagPickupCancel(playerId);
        return;
      case ClientMessageType.CastleCapture: {
        const result = zone.castleCaptureStart(playerId);
        if (result === "ok") return;
        const code: ErrorCode = result === "no_guild" ? ErrorCode.CastleNoGuild : result === "busy" ? ErrorCode.BagBusy : ErrorCode.CastleDenied;
        const texts = {
          no_castle: say("srv.castle.none"),
          dead: say("srv.castle.dead"),
          no_guild: say("srv.castle.no_guild"),
          owner: say("srv.castle.owner"),
          no_flag: say("srv.castle.no_flag"),
          far: say("srv.castle.far"),
          busy: say("srv.castle.busy"),
        } as const;
        this.sendError(session, code, texts[result]);
        return;
      }
      case ClientMessageType.CastleTakeBag: {
        const result = this.takeCastleBag(playerId);
        if (result.ok) return;
        if (result.reason === "not_owner") this.sendError(session, ErrorCode.CastleNotOwner, say("srv.castle.not_owner"));
        else if (result.reason === "busy") this.sendError(session, ErrorCode.BagBusy, say("srv.bag.busy"));
        else if (result.reason === "far") this.sendError(session, ErrorCode.CastleDenied, say("srv.castle.chest_far"));
        else if (result.reason === "empty") this.sendError(session, ErrorCode.CastleDenied, say("srv.castle.chest_empty"));
        else this.sendError(session, ErrorCode.CastleDenied, say("srv.castle.none"));
        return;
      }
      case ClientMessageType.BagPickup: {
        const result = zone.bagPickupStart(playerId);
        if (result === "ok") return;
        const texts = {
          dead: say("srv.bag.dead"),
          carrying: say("srv.bag.busy"),
          busy: say("srv.bag.busy"),
          none: say("srv.bag.none"),
          far: say("srv.bag.far"),
        } as const;
        this.sendError(session, result === "carrying" || result === "busy" ? ErrorCode.BagBusy : ErrorCode.BagBlocked, texts[result]);
        return;
      }
    }
  }

  /** Tecla B ([MUN-08]): a zona começa o ritual de voltar ao lobby; recusa vira erro com o motivo. */
  private handleRecall(session: Session): void {
    if (session.zone === null || session.account === null || session.arena !== null || session.horde !== null) return;
    const refused: "dead" | "combat" | "here" | "busy" | "bag" | null = session.zone.startRecall(session.account.playerId);
    if (refused !== null) this.sendError(session, ErrorCode.ExitBlocked, say(`srv.recall.${refused}`));
  }

  /**
   * Troca de zona sem portal ([MUN-07]): passou por um arco (`spawn` = o lugar de chegada do arco) ou vai renascer no
   * lobby (`spawn` ausente = lugar de nascer da zona). Sai da zona atual (salva a posição de lá, sai do grupo e da troca)
   * e entra na nova com um novo `welcome` na hora (o save da posição no banco não é esperado): o cliente troca de cena.
   * Zona de destino que não existe ou lotada: fica onde está.
   */
  private moveToZone(session: Session, target: string, spawn: SpawnPoint | undefined, why: string): void {
    const zone: Zone | null = session.zone;
    const destination: Zone | undefined = this.zones.get(target);
    if (session.account === null || zone === null || session.arena !== null || session.horde !== null || destination === undefined || destination === zone) return;
    if (destination.size >= destination.config.maxPlayers) {
      this.sendError(session, ErrorCode.ExitBlocked, say("srv.exit.full"));
      return;
    }
    // A bolsa do castelo vai junto pelo arco (não cai); no lobby ela é entregue ([JOGO-29]).
    const bag: BagInfo | null = zone.takeCarriedBag(session.account.playerId);
    // Sem esperar o banco: a parte síncrona de leaveZone (sai da zona, guarda a posição na sessão) já rodou quando
    // ela devolve a promessa; o save corre em paralelo e o welcome sai na hora.
    void this.leaveZone(session);
    const current: Account | null = session.account;
    if (current === null || session.socket.readyState !== WebSocket.OPEN) return;
    this.log(`[${zone.config.id}] ${current.username} ${why} → ${destination.config.id}`);
    this.enterZone(session, current, destination, spawn);
    if (bag !== null) this.arriveWithBag(session, current.playerId, destination, bag);
  }

  /**
   * Chegou a `destination` carregando `bag` ([JOGO-29]): no lobby entrega o gold inteiro ao jogador (com ou sem guilda) e a
   * bolsa some; em outro mapa ela continua nas costas. Se ele não chegou (zona recusou), a bolsa volta ao baú.
   */
  private arriveWithBag(session: Session, playerId: string, destination: Zone, bag: BagInfo): void {
    if (session.zone !== destination) {
      this.castles.restore(bag.mapId, bag.gold);
      this.castles.release(playerId);
      return;
    }
    if (destination.config.id === LOBBY_ZONE_ID) {
      destination.addGold(playerId, bag.gold);
      this.castles.settle(bag.mapId, bag.gold);
      this.castles.release(playerId);
      if (session.socket.readyState === WebSocket.OPEN) {
        session.socket.send(encodeServerMessage({ type: ServerMessageType.BagNotice, data: { kind: "delivered", ...say("srv.bag.delivered", { n: bag.gold }) } }));
      }
      this.log(`[${destination.config.id}] ${session.account?.username ?? playerId} entregou uma bolsa de ${bag.gold} moedas (castelo ${bag.mapId})`);
    } else if (!destination.giveBag(playerId, bag)) {
      this.castles.restore(bag.mapId, bag.gold);
      this.castles.release(playerId);
    }
  }

  /**
   * Põe a sessão na zona comum `zone` e manda o `welcome`: em `spawn` (arco, [MUN-07]) ou, sem ele, na posição salva se
   * for desta zona, senão no lugar de nascer.
   */
  private enterZone(session: Session, account: Account, zone: Zone, spawn?: SpawnPoint): void {
    if (account.body === null) return;
    const body: BodyType = account.body;
    const socket: WebSocket = session.socket;
    const result: JoinResult = zone.join(
      {
        id: account.playerId,
        name: account.username,
        // Guarda-roupa ([JOGO-37]): o visual cosmético que todos veem sai dele com o que veste. Convidado não usa.
        wardrobe: account.guest ? EMPTY_WARDROBE : account.premium.wardrobe,
        body,
        send: (text: string): void => {
          if (socket.readyState === WebSocket.OPEN) socket.send(text);
        },
        // Matou um monstro ([JOGO-12]): guarda o nível/XP novo na sessão (próxima entrada) e no banco.
        onProgress: (progress: Progress): void => {
          const levelChanged: boolean = session.account !== null && session.account.progress.level !== progress.level;
          if (session.account !== null) session.account = { ...session.account, progress };
          // Subiu/desceu de nível: a lista da guilda mostra o nível novo ([SOC-06]).
          if (levelChanged) this.guilds.refreshMember(account.playerId);
          // Subiu de nível caçando: conclui o tutorial ([JOGO-40]). Fora da chamada: o prêmio mexe no progresso de novo.
          if (levelChanged && progress.level >= TUTORIAL_TARGET_LEVEL && session.account?.tutorial === TutorialStep.Hunt) {
            setImmediate(() => this.advanceTutorial(session, TutorialStep.Hunt));
          }
          this.options.accounts.saveProgress(account.playerId, progress).catch((error: unknown) => {
            console.error(`[${session.connectionId}] falha ao salvar nível/XP de ${account.username}:`, error);
          });
        },
        // Contadores do perfil ([SOC-08]): na sessão (próxima entrada) e no banco.
        onStats: (stats: PlayerStats): void => {
          const current: Account | null = session.account;
          if (current === null) return;
          // Rankings do dia/semana ([SOC-07]): soma só o que aumentou agora (XP de monstros, jogadores mortos).
          const periods: PeriodCounters = addToPeriods(current.periods, stats.monsterXp - current.stats.monsterXp, stats.kills - current.stats.kills, Date.now());
          session.account = { ...current, stats, periods };
          this.options.accounts.saveStats(account.playerId, stats, periods).catch((error: unknown) => {
            console.error(`[${session.connectionId}] falha ao salvar os contadores de ${account.username}:`, error);
          });
        },
        // Morreu ([JOGO-21]): sorteia a peça da roleta (pode quebrar) e manda a tela de morte.
        onDeath: (info: DeathInfo): void => {
          void this.handleDeath(session, info);
        },
        // VIP / poção de XP ([JOGO-27]): lido a cada recompensa (o VIP pode acabar no meio da sessão).
        rewardMultipliers: (): { readonly xp: number; readonly gold: number } =>
          session.account === null ? { xp: 1, gold: 1 } : rewardMultipliers(session.account.premium, Date.now()),
        // Configuração → "Convites de grupo: Ocultar" ([SOC-04]): lido a cada convite, então mudar vale na hora.
        hidesGroupInvites: (): boolean => session.account?.social.groupInvites === "hide",
        // Troca ([SOC-05]): "Pedidos de troca: Ocultar", a mochila da conta e o resultado.
        hidesTradeRequests: (): boolean => session.account?.social.tradeRequests === "hide",
        bag: (): readonly ItemStack[] => session.account?.inventory.bag ?? [],
        bagCapacity: (): number => (session.account === null ? BAG_CAPACITY : bagCapacityOf(session.account.inventory)),
        onTradeBag: (bag: readonly ItemStack[]): void => {
          void this.applyTradeBag(session, bag);
        },
        // Coleta ([JOGO-34]): o item entra na mochila na hora (a zona precisa saber se coube).
        onGather: (itemId: string): boolean => this.onGathered(session, itemId),
        onDrop: (itemId: string, count: number): void => void this.giveStackable(session, itemId, count),
        // Arco/portão ([MUN-07]): vai para o mapa do outro lado, na frente do arco de volta.
        onExit: (exit: ZoneExit): void =>
          this.moveToZone(session, exit.to, { x: exit.arrival.x, y: 0, z: exit.arrival.z, rotY: exit.arrival.rotY }, `passou pelo arco`),
        // Morreu num mapa da grade: renasce no lobby ([MUN-07]).
        onRespawnElsewhere: (target: string): void => this.moveToZone(session, target, undefined, "renasceu"),
      },
      spawn ?? GameServer.spawnFrom(account.lastPosition, zone),
      basicAttackOf(account.inventory),
      equippedAbilities(account.inventory),
      lookOf(account.inventory),
      bonusHpOf(account.inventory),
      account.progress,
      attributeEffectsOf(account.inventory),
      lookLevelsOf(account.inventory),
      account.stats,
    );
    if (result.status === "full") {
      this.reject(session, ErrorCode.ZoneFull, say("srv.zone.full"));
      return;
    }

    session.zone = zone;
    socket.send(
      encodeServerMessage({
        type: ServerMessageType.Welcome,
        data: {
          playerId: account.playerId,
          zone: zone.config.id,
          tick: zone.tickNumber,
          sim: zone.simParams,
          pvp: zone.config.pvp,
          players: result.players,
          npcs: zone.npcSnapshots(),
          chests: zone.chestViews(),
          exits: (zone.config.exits ?? []).map(exitView),
          gatherNodes: zone.gatherNodeViews(),
          recipes: recipeViews(),
        },
      }),
    );
    void this.sendFriends(account.playerId);
    // Tag da guilda no nome para a zona inteira ([SOC-06]) e o nível dele na lista da guilda.
    zone.setGuild(account.playerId, this.guilds.guildOf(account.playerId));
    // Castelo e bolsas do mapa ([JOGO-29]): o estado de agora, depois do welcome.
    zone.sendCastleViews(account.playerId);
    this.guilds.refreshMember(account.playerId);
    // Mercado ([JOGO-25]): o que vendeu enquanto estava fora (as moedas já entraram na conta).
    for (const sale of this.market.takeUnnotifiedSales(account.playerId)) this.sendMarketSold(account.playerId, sale);
    this.tutorialZoneEntered(session, zone);
    this.log(`[${zone.config.id}] ${account.username} entrou (${zone.size} online)`);
  }

  // --- Coliseu ([JOGO-28]) ---

  /** Envia pelo socket desta sessão (se aberto): o `send` de quem entra/volta para uma arena. */
  private static senderOf(session: Session): (text: string) => void {
    return (text: string): void => {
      if (session.socket.readyState === WebSocket.OPEN) session.socket.send(text);
    };
  }

  /** `true` se `playerId` está vivo nas pedras da praça de uma zona comum (onde se entra na fila do Coliseu). */
  private inColosseumSquare(session: Session, playerId: string): boolean {
    const zone: Zone | null = session.zone;
    if (zone === null || session.arena !== null || zone.config.arena !== undefined) return false;
    const half: number = zone.config.safeZoneHalf ?? 0;
    const snapshot: PlayerSnapshot | undefined = zone.getSnapshot(playerId);
    return half > 0 && snapshot !== undefined && !snapshot.dead && inSafeZone(snapshot.x, snapshot.z, half);
  }

  /** Tela do Coliseu: ranking por modo, Pontos, bloqueio, fila e teto diário. */
  private sendColosseumInfo(session: Session): void {
    const account: Account | null = session.account;
    if (account === null) return;
    const now: number = Date.now();
    const record: ColosseumRecord = account.colosseum;
    const data: ColosseumInfoData = {
      rating: record.rating,
      points: record.points,
      banSeconds: Math.max(0, Math.ceil((record.banUntil - now) / 1000)),
      queued: this.colosseum.queuedMode(account.playerId),
      waiting: this.colosseum.waiting(),
      rewardsToday: rewardsToday(record.daily, now),
      rewardsLimit: DAILY_REWARD_LIMIT,
    };
    this.sendTo(account.playerId, { type: ServerMessageType.ColosseumInfo, data });
  }

  /** Entrar na fila: conta registrada, vivo nas pedras da praça, sem bloqueio, uma fila por vez, healer fora do 1x1. */
  private handleColosseumQueue(session: Session, mode: ColosseumMode): void {
    const account: Account | null = session.account;
    if (account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first"));
      return;
    }
    if (account.guest) {
      this.sendError(session, ErrorCode.ColosseumGuest, say("srv.colosseum.guest"));
      return;
    }
    if (!this.inColosseumSquare(session, account.playerId)) {
      this.sendError(session, ErrorCode.ColosseumNotInSquare, say("srv.colosseum.not_in_square"));
      return;
    }
    // Uma fila por vez: Horda e Coliseu se excluem ([JOGO-42]).
    if (this.horde.isQueued(account.playerId) || this.horde.matchOf(account.playerId) !== undefined) {
      this.sendError(session, ErrorCode.ColosseumAlreadyQueued, say("srv.colosseum.already_queued"));
      return;
    }
    const now: number = Date.now();
    const result = this.colosseum.join(account.playerId, mode, loadoutOf(account.inventory), account.progress.level, now, account.colosseum.banUntil, account.premium.wardrobe);
    if (!result.ok) {
      if (result.reason === "queue_banned") {
        const minutes: number = Math.max(1, Math.ceil((account.colosseum.banUntil - now) / 60_000));
        this.sendError(session, ErrorCode.ColosseumBanned, say("srv.colosseum.banned", { minutes }));
      } else if (result.reason === "healer_not_allowed") {
        this.sendError(session, ErrorCode.ColosseumHealerNotAllowed, say("srv.colosseum.healer_not_allowed"));
      } else {
        this.sendError(session, ErrorCode.ColosseumAlreadyQueued, say("srv.colosseum.already_queued"));
      }
      return;
    }
    this.sendColosseumInfo(session);
  }

  /** Uma vez por segundo: quem saiu da praça (ou morreu, ou caiu) sai da fila, com aviso. */
  private checkColosseumSquare(): void {
    const now: number = Date.now();
    for (const playerId of this.colosseum.queuedPlayers()) {
      const session: Session | undefined = this.online.get(playerId);
      if (session !== undefined && this.inColosseumSquare(session, playerId)) continue;
      this.colosseum.leaveQueue(playerId, now);
      if (session === undefined) continue;
      this.sendError(session, ErrorCode.ColosseumNotInSquare, say("srv.colosseum.left_square"));
      this.sendColosseumInfo(session);
    }
  }

  /** Nome, corpo e envio de quem vai entrar numa partida; `null` = offline. */
  private arenaParticipant(playerId: string): { readonly name: string; readonly body: BodyType; readonly send: (text: string) => void } | null {
    const session: Session | undefined = this.online.get(playerId);
    const account: Account | null | undefined = session?.account;
    if (session === undefined || account === null || account === undefined || session.socket.readyState !== WebSocket.OPEN) return null;
    return { name: account.username, body: account.body ?? "male", send: GameServer.senderOf(session) };
  }

  /**
   * A partida começou: sai da zona comum (salva a posição da praça, sai do grupo e da troca) e entra na arena. A
   * posição salva não muda até voltar (a da arena nunca é gravada).
   */
  private enterArena(playerId: string, match: ArenaMatch): void {
    const session: Session | undefined = this.online.get(playerId);
    if (session === undefined) return;
    void this.leaveZone(session);
    this.attachArena(session, match);
  }

  /** Liga a sessão à arena (entrada ou reconexão) e manda o `welcome` da arena e o placar. */
  private attachArena(session: Session, match: ArenaMatch): void {
    const account: Account | null = session.account;
    if (account === null) return;
    session.arena = match;
    session.zone = match.zone;
    const zone: Zone = match.zone;
    const team: 0 | 1 = match.teamOf(account.playerId) ?? 0;
    const radius: number = zone.config.arena?.radius ?? 0;
    this.sendTo(account.playerId, {
      type: ServerMessageType.Welcome,
      data: {
        playerId: account.playerId,
        zone: zone.config.id,
        tick: zone.tickNumber,
        sim: zone.simParams,
        pvp: true,
        players: zone.playersInfo(),
        npcs: [],
        chests: [],
        kind: "arena",
        arena: { radius, team, barrierGap: ARENA_BARRIER_GAP },
        exits: [],
        gatherNodes: [],
        recipes: recipeViews(),
      },
    });
    // As cartas, o ataque e a ficha dos itens do cliente saem do `inventory`: na arena vai o inventário das peças da partida
    // (as peças vestidas ao entrar na fila); o real volta ao sair ({@link returnFromArena}).
    this.sendArenaInventory(account.playerId, match);
    this.sendTo(account.playerId, { type: ServerMessageType.ColosseumState, data: Colosseum.stateFor(match, account.playerId) });
    this.log(`[coliseu] ${account.username} na arena ${zone.config.id} (time ${team})`);
  }

  /** Manda a `playerId` o inventário de arena dele (as peças da partida, mochila vazia) como `inventory`. */
  private sendArenaInventory(playerId: string, match: ArenaMatch): void {
    const inventory = match.inventoryOf(playerId);
    if (inventory !== undefined) this.sendTo(playerId, { type: ServerMessageType.Inventory, data: inventoryView(inventory) });
  }

  /** Sai da arena e volta para a zona da posição salva (a praça de onde saiu). Socket fechado: só solta. */
  private returnFromArena(session: Session): void {
    session.arena = null;
    session.zone = null;
    const account: Account | null = session.account;
    if (account === null || session.socket.readyState !== WebSocket.OPEN) return;
    const home: Zone | undefined = this.zones.get(account.lastPosition?.zone ?? "") ?? this.zones.values().next().value;
    if (home !== undefined) this.enterZone(session, account, home);
    // O cliente estava com o inventário da arena: volta o da conta (cartas e ataque de verdade).
    this.sendInventory(session);
  }

  /** Abandonou: 10 min sem fila agora; volta à praça se ainda está na arena (a perda de ranking vem no fim). */
  private onArenaAbandon(playerId: string, match: ArenaMatch, reason: AbandonReason): void {
    void this.updateColosseumRecord(playerId, (record) => withBan(record, Date.now() + ABANDON_BAN_MS));
    const session: Session | undefined = this.online.get(playerId);
    if (session !== undefined && session.arena === match) this.returnFromArena(session);
    this.log(`[coliseu] ${session?.account?.username ?? playerId} abandonou (${reason})`);
  }

  /**
   * Muda os dados do Coliseu de `playerId`: online, na sessão e no banco; offline, lendo do banco.
   */
  private async updateColosseumRecord(playerId: string, change: (record: ColosseumRecord) => ColosseumRecord): Promise<void> {
    try {
      const session: Session | undefined = this.online.get(playerId);
      const account: Account | null | undefined = session?.account;
      if (session !== undefined && account !== null && account !== undefined) {
        const colosseum: ColosseumRecord = change(account.colosseum);
        session.account = { ...account, colosseum };
        await this.options.accounts.saveColosseum(playerId, colosseum);
        return;
      }
      const target = await this.options.accounts.loadColosseumTarget(playerId);
      if (target !== null) await this.options.accounts.saveColosseum(playerId, change(target.colosseum));
    } catch (error: unknown) {
      console.error(`[coliseu] falha ao salvar os dados de ${playerId}:`, error);
    }
  }

  /**
   * Fim da partida: prêmio e ranking de cada jogador (tabela de `src/arena/rewards.ts`; anulada = só a punição de quem
   * abandonou), aplicados na conta ANTES de voltar à praça (a zona já recebe o progresso novo); depois `colosseum_result`.
   * Quem está offline recebe o mesmo, lido e gravado no banco.
   */
  private async settleColosseum(match: ArenaMatch, result: ArenaMatchResult): Promise<void> {
    const now: number = Date.now();
    const size: number = teamSize(match.mode);
    this.log(`[coliseu] partida ${match.id} (${match.mode}) acabou: ${result.annulled ? "anulada" : `vencedor ${result.winner ?? "empate"}`}, ${result.score[0]}x${result.score[1]}`);
    for (const player of result.players) {
      const unpaid: boolean = result.annulled && player.outcome !== "abandon";
      const rewardFor = (level: number, premium: Account["premium"], record: ColosseumRecord): ColosseumReward =>
        unpaid
          ? NO_COLOSSEUM_REWARD
          : colosseumReward({
              outcome: player.outcome,
              level,
              teamSize: size,
              teammateAbandoned: player.teammateAbandoned,
              multipliers: rewardMultipliers(premium, now),
              rewardedToday: rewardsToday(record.daily, now),
            });
      try {
        const session: Session | undefined = this.online.get(player.id);
        const account: Account | null | undefined = session?.account;
        if (session !== undefined && account !== null && account !== undefined) {
          const reward: ColosseumReward = rewardFor(account.progress.level, account.premium, account.colosseum);
          const progress: Progress = applyRewardToProgress(account.progress, reward);
          const colosseum: ColosseumRecord = unpaid ? account.colosseum : applyMatchToRecord(account.colosseum, match.mode, reward, now);
          session.account = { ...account, progress, colosseum };
          if (session.arena === match) this.returnFromArena(session);
          if (progress.level !== account.progress.level) this.guilds.refreshMember(player.id);
          this.sendTo(player.id, {
            type: ServerMessageType.ColosseumResult,
            data: {
              mode: match.mode,
              outcome: player.outcome,
              annulled: result.annulled,
              winner: result.winner,
              score: result.score,
              gold: reward.gold,
              xp: reward.xp,
              points: reward.points,
              ratingDelta: colosseum.rating[match.mode] - account.colosseum.rating[match.mode],
              rating: colosseum.rating[match.mode],
              rewarded: reward.rewarded,
              level: progress.level,
            },
          });
          await this.options.accounts.saveProgress(player.id, progress);
          await this.options.accounts.saveColosseum(player.id, colosseum);
          continue;
        }
        const target = await this.options.accounts.loadColosseumTarget(player.id);
        if (target === null) continue;
        const reward: ColosseumReward = rewardFor(target.progress.level, target.premium, target.colosseum);
        await this.options.accounts.saveProgress(player.id, applyRewardToProgress(target.progress, reward));
        if (!unpaid) await this.options.accounts.saveColosseum(player.id, applyMatchToRecord(target.colosseum, match.mode, reward, now));
      } catch (error: unknown) {
        console.error(`[coliseu] falha ao dar o prêmio de ${player.id}:`, error);
      }
    }
  }

  // --- Horda ([JOGO-42]) ---

  /** `true` se `playerId` está vivo no lobby (onde se entra na fila da Horda), fora de qualquer partida. */
  private inHordeLobby(session: Session, playerId: string): boolean {
    const zone: Zone | null = session.zone;
    if (zone === null || session.arena !== null || session.horde !== null || zone.config.id !== LOBBY_ZONE_ID) return false;
    const snapshot: PlayerSnapshot | undefined = zone.getSnapshot(playerId);
    return snapshot !== undefined && !snapshot.dead;
  }

  /** Tela da Horda: se está na fila e quantos esperam. */
  private sendHordeInfo(session: Session): void {
    const account: Account | null = session.account;
    if (account === null) return;
    this.sendTo(account.playerId, { type: ServerMessageType.HordeInfo, data: { queued: this.horde.isQueued(account.playerId), waiting: this.horde.waiting } });
  }

  /**
   * Entrar na fila da Horda: conta registrada, vivo no lobby, uma fila por vez (Coliseu OU Horda). Em grupo só o líder
   * puxa e **todos** precisam estar no lobby, vivos, online, com 1 vaga na mochila (a Sacola de horda).
   */
  private handleHordeQueue(session: Session): void {
    const account: Account | null = session.account;
    if (account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first"));
      return;
    }
    const me: string = account.playerId;
    if (account.guest) {
      this.sendError(session, ErrorCode.HordeGuest, say("srv.horde.guest"));
      return;
    }
    if (!this.inHordeLobby(session, me)) {
      this.sendError(session, ErrorCode.HordeNotInLobby, say("srv.horde.not_in_lobby"));
      return;
    }
    const group = session.zone?.groupOf(me) ?? null;
    if (group !== null && group.leaderId !== me) {
      this.sendError(session, ErrorCode.HordeNotLeader, say("srv.horde.not_leader"));
      return;
    }
    const memberIds: string[] = group === null ? [me] : group.members.map((member) => member.id);
    for (const id of memberIds) {
      const other: Session | undefined = this.online.get(id);
      const otherAccount: Account | null | undefined = other?.account;
      if (other === undefined || otherAccount === null || otherAccount === undefined || !this.inHordeLobby(other, id)) {
        this.sendError(session, ErrorCode.HordeNotInLobby, say("srv.horde.not_in_lobby"));
        return;
      }
      if (otherAccount.guest) {
        this.sendError(session, ErrorCode.HordeGuest, say("srv.horde.guest"));
        return;
      }
      if (this.horde.isQueued(id) || this.horde.matchOf(id) !== undefined || this.colosseum.queuedMode(id) !== null || this.colosseum.matchOf(id) !== undefined) {
        this.sendError(session, ErrorCode.HordeAlreadyQueued, say("srv.horde.already_queued"));
        return;
      }
      if (!hasRoomForHordeBag(otherAccount.inventory)) {
        this.sendError(session, ErrorCode.HordeNoBagSpace, say("srv.horde.no_bag_space", { name: otherAccount.username }));
        return;
      }
    }
    if (!this.horde.join(me, memberIds).ok) {
      this.sendError(session, ErrorCode.HordeAlreadyQueued, say("srv.horde.already_queued"));
      return;
    }
    for (const id of memberIds) {
      const other: Session | undefined = this.online.get(id);
      if (other !== undefined) this.sendHordeInfo(other);
    }
  }

  /** Uma vez por segundo: quem saiu do lobby (ou morreu, ou caiu) tira o grupo todo da fila, com aviso. */
  private checkHordeLobby(): void {
    for (const playerId of this.horde.queuedPlayers()) {
      if (!this.horde.isQueued(playerId)) continue;
      const session: Session | undefined = this.online.get(playerId);
      if (session !== undefined && this.inHordeLobby(session, playerId)) continue;
      this.horde.leaveQueue(playerId);
      if (session === undefined) continue;
      this.sendError(session, ErrorCode.HordeNotInLobby, say("srv.horde.left_lobby"));
      this.sendHordeInfo(session);
    }
  }

  /** Nome e envio de quem vai entrar numa partida; `null` = offline. */
  private hordeParticipant(playerId: string): { readonly name: string; readonly send: (text: string) => void } | null {
    const session: Session | undefined = this.online.get(playerId);
    const account: Account | null | undefined = session?.account;
    if (session === undefined || account === null || account === undefined || session.socket.readyState !== WebSocket.OPEN) return null;
    return { name: account.username, send: GameServer.senderOf(session) };
  }

  /** A partida começou: sai do lobby (salva a posição, sai do grupo e da troca) e entra na arena da Horda. */
  private enterHorde(playerId: string, match: HordeMatch): void {
    const session: Session | undefined = this.online.get(playerId);
    if (session === undefined) return;
    void this.leaveZone(session);
    this.attachHorde(session, match);
  }

  /**
   * Liga a sessão à arena da Horda (entrada ou reconexão): põe o corpo na zona da partida (só na primeira vez; na volta
   * ele já está lá e só se ressincroniza a visão) com a mochila e o nível REAIS, manda o `welcome` da Horda, o
   * inventário e o estado. O membro da zona não leva nenhum ouvinte da conta: monstro morto não dá nada e morrer não tira
   * nada (o prêmio vem no fim, {@link settleHorde}).
   */
  private attachHorde(session: Session, match: HordeMatch): void {
    const account: Account | null = session.account;
    if (account === null || account.body === null) return;
    const zone: Zone = match.zone;
    const id: string = account.playerId;
    session.arena = null;
    session.horde = match;
    session.zone = zone;
    if (zone.hasPlayer(id)) {
      zone.resyncPlayer(id);
    } else {
      const result: JoinResult = zone.join(
        { id, name: account.username, body: account.body, wardrobe: account.premium.wardrobe, send: match.sendFor(id) },
        undefined,
        basicAttackOf(account.inventory),
        equippedAbilities(account.inventory),
        lookOf(account.inventory),
        bonusHpOf(account.inventory),
        account.progress,
        attributeEffectsOf(account.inventory),
        lookLevelsOf(account.inventory),
        account.stats,
      );
      if (result.status === "full") {
        this.reject(session, ErrorCode.ZoneFull, say("srv.zone.full"));
        return;
      }
    }
    this.sendTo(id, {
      type: ServerMessageType.Welcome,
      data: {
        playerId: id,
        zone: zone.config.id,
        tick: zone.tickNumber,
        sim: zone.simParams,
        pvp: false,
        players: zone.playersInfo(),
        npcs: zone.npcSnapshots(),
        chests: [],
        kind: "horde",
        horde: { radius: zone.config.horde?.radius ?? 0 },
        exits: [],
        gatherNodes: [],
        recipes: recipeViews(),
      },
    });
    this.sendInventory(session);
    this.sendTo(id, { type: ServerMessageType.HordeState, data: Horde.stateFor(match, id) });
    this.log(`[horde] ${account.username} na arena ${zone.config.id}`);
  }

  /** Sai da arena da Horda e volta ao lobby (a posição salva). Socket fechado: só solta. */
  private returnFromHorde(session: Session): void {
    session.horde = null;
    session.zone = null;
    const account: Account | null = session.account;
    if (account === null || session.socket.readyState !== WebSocket.OPEN) return;
    const home: Zone | undefined = this.zones.get(account.lastPosition?.zone ?? LOBBY_ZONE_ID) ?? this.zones.get(LOBBY_ZONE_ID) ?? this.zones.values().next().value;
    if (home !== undefined) this.enterZone(session, account, home);
    this.sendInventory(session);
  }

  /**
   * Fim da partida da Horda: saiu pela votação → XP e moedas da horda (VIP/poção multiplicam) e a Sacola de horda +N na
   * mochila, de **todos** (inclusive quem está offline: lido e gravado no banco); todos mortos ou cancelada → nada. A corrida
   * (grupo e horda alcançada) vai para o ranking, menos na cancelada. Depois cada um volta ao lobby e recebe
   * `horde_result`.
   */
  private async settleHorde(match: HordeMatch, result: HordeMatchResult): Promise<void> {
    const now: number = Date.now();
    this.log(`[horde] partida ${match.id} acabou: ${result.outcome}, horda ${result.wave}, ${result.members.length} jogador(es)`);
    if (result.outcome !== "cancelled") {
      try {
        await this.options.accounts.saveHordeRun(makeRun(result.members, result.wave, result.endedAtMs));
      } catch (error: unknown) {
        console.error(`[horde] falha ao gravar a corrida de ${match.id}:`, error);
      }
    }
    for (const member of result.members) {
      try {
        const session: Session | undefined = this.online.get(member.id);
        const account: Account | null | undefined = session?.account;
        if (session !== undefined && account !== null && account !== undefined) {
          const prize = GameServer.hordePrize(result, account.progress, account.inventory, account.premium, now);
          session.account = { ...account, progress: prize.progress, inventory: prize.inventory };
          if (session.horde === match) this.returnFromHorde(session);
          if (prize.progress.level !== account.progress.level) this.guilds.refreshMember(member.id);
          this.sendTo(member.id, {
            type: ServerMessageType.HordeResult,
            data: { outcome: result.outcome, wave: result.wave, gold: prize.reward.gold, xp: prize.reward.xp, bags: prize.bags, level: prize.progress.level },
          });
          await this.options.accounts.saveProgress(member.id, prize.progress);
          await this.options.accounts.saveInventory(member.id, prize.inventory);
          continue;
        }
        if (result.outcome !== "left") continue;
        const target = await this.options.accounts.loadHordeTarget(member.id);
        if (target === null) continue;
        const prize = GameServer.hordePrize(result, target.progress, target.inventory, target.premium, now);
        await this.options.accounts.saveProgress(member.id, prize.progress);
        await this.options.accounts.saveInventory(member.id, prize.inventory);
      } catch (error: unknown) {
        console.error(`[horde] falha ao dar o prêmio de ${member.id}:`, error);
      }
    }
  }

  /** O que a conta recebe no fim da partida: só no `left`. Puro (a conta online e a offline usam a mesma conta). */
  private static hordePrize(
    result: HordeMatchResult,
    progress: Progress,
    inventory: Account["inventory"],
    premium: Account["premium"],
    now: number,
  ): { readonly progress: Progress; readonly inventory: Account["inventory"]; readonly reward: HordeReward; readonly bags: number } {
    if (result.outcome !== "left") return { progress, inventory, reward: { xp: 0, gold: 0 }, bags: 0 };
    const reward: HordeReward = hordeReward(result.wave, rewardMultipliers(premium, now));
    const withBag: Account["inventory"] | null = giveHordeBag(inventory, result.wave);
    return { progress: addXp(addGold(progress, reward.gold), reward.xp), inventory: withBag ?? inventory, reward, bags: withBag === null ? 0 : 1 };
  }

  /**
   * Abrir uma Sacola de horda da mochila (só fora da arena, [JOGO-42]): 5 sorteios; sem espaço para o resultado nada é
   * gasto. Responde `horde_bag_result` e o `inventory` novo.
   */
  private async handleHordeBagOpen(session: Session, uid: string): Promise<void> {
    const account: Account | null = session.account;
    if (account === null) {
      this.sendError(session, ErrorCode.NotAuthenticated, say("srv.login_first"));
      return;
    }
    const result: HordeBagOpenResult = openHordeBag(account.inventory, uid, Math.random);
    if (!result.ok) {
      this.sendError(session, ErrorCode.HordeBagFailed, result.reason === "not_a_bag" ? say("srv.horde.bag_not_found") : say("srv.horde.bag_failed"));
      return;
    }
    session.account = { ...account, inventory: result.inventory };
    session.zone?.tradeBelongingsChanged(account.playerId);
    this.sendInventory(session);
    this.sendTo(account.playerId, {
      type: ServerMessageType.HordeBagResult,
      data: { wave: result.wave, items: result.loot.items.flatMap((stack) => itemView(stack) ?? []), fragments: result.loot.fragments },
    });
    try {
      await this.options.accounts.saveInventory(account.playerId, result.inventory);
    } catch (error: unknown) {
      console.error(`[${session.connectionId}] falha ao salvar inventário (sacola de horda) de ${account.username}:`, error);
    }
  }

  /**
   * Moedas para uma conta online que não está numa zona comum (na arena do Coliseu, [JOGO-28], ou na Horda, [JOGO-42]): soma no progresso da sessão (a
   * verdade da conta) e salva. `false` = não está online assim (quem chama soma direto no banco).
   */
  private creditOnlineAccount(playerId: string, amount: number): boolean {
    const session: Session | undefined = this.online.get(playerId);
    const account: Account | null | undefined = session?.account;
    if (session === undefined || account === null || account === undefined || (session.arena === null && session.horde === null)) return false;
    const progress: Progress = { ...account.progress, gold: account.progress.gold + amount };
    session.account = { ...account, progress };
    this.options.accounts.saveProgress(playerId, progress).catch((error: unknown) => console.error(`[mercado] falha ao pagar ${playerId}:`, error));
    return true;
  }

  /** Tira a sessão da zona e salva a posição. Pode ser chamada mais de uma vez. */
  private async leaveZone(session: Session): Promise<void> {
    const zone: Zone | null = session.zone;
    const account: Account | null = session.account;
    session.zone = null;
    if (zone === null || account === null) return;

    const playerId: string = account.playerId;
    const snapshot: PlayerSnapshot | undefined = zone.getSnapshot(playerId);
    zone.leave(playerId);
    if (snapshot === undefined) return;

    // Saiu morto de um mapa da grade ([MUN-07]): volta no lobby (no meio), não no lugar onde morreu.
    const respawnZone: string | undefined = zone.config.respawnZone;
    const position: SavedPosition =
      snapshot.dead && respawnZone !== undefined
        ? { zone: respawnZone, x: 0, y: 0, z: 0, rotY: 0 }
        : { zone: zone.config.id, x: snapshot.x, y: snapshot.y, z: snapshot.z, rotY: snapshot.rotY };
    // A conta em memória da sessão também é atualizada: um `join` na mesma conexão volta aqui.
    session.account = { ...account, lastPosition: position };
    try {
      await this.options.accounts.savePosition(playerId, position);
    } catch (error: unknown) {
      console.error(`[${zone.config.id}] falha ao salvar posição de ${account.username}:`, error);
    }
  }

  /** Volta à última posição se ela for desta zona; senão, spawn padrão (aleatório perto do centro). */
  private static spawnFrom(last: SavedPosition | null, zone: Zone): SpawnPoint | undefined {
    if (last === null || last.zone !== zone.config.id) return undefined;
    return { x: last.x, y: last.y, z: last.z, rotY: last.rotY };
  }

  private sendError(session: Session, code: ErrorCode, text: ServerText): void {
    if (session.socket.readyState !== WebSocket.OPEN) return;
    session.socket.send(encodeServerMessage({ type: ServerMessageType.Error, data: { code, ...text } }));
  }

  /**
   * Versão publicada do pacote do jogo se `client` está rodando uma MENOR (precisa atualizar); senão `undefined`.
   * Dev (`pack` 0), cliente que não disse o pacote e plataforma sem manifesto nunca precisam ([INFRA-08]).
   */
  private outdatedBy(client: ClientBuild | null): number | undefined {
    if (client === null || client.pack <= 0) return undefined;
    const published: number | undefined = this.updates.latestVersion(client.platform);
    return published !== undefined && client.pack < published ? published : undefined;
  }

  /**
   * Manda o cliente atualizar: `update_required { version }`, sai da zona (salvando a posição) e fecha com
   * {@link CloseCode.UpdateRequired}. O cliente baixa o pacote novo sozinho e entra de novo com a sessão salva.
   */
  private requireUpdate(session: Session, version: number): void {
    if (session.socket.readyState === WebSocket.OPEN) {
      session.socket.send(encodeServerMessage({ type: ServerMessageType.UpdateRequired, data: { version } }));
    }
    void this.leaveZone(session);
    session.dropReason = `pacote ${session.client?.pack ?? "?"} desatualizado (publicado ${version})`;
    this.closeSoon(session, CloseCode.UpdateRequired, "update_required");
    const who: string = session.account?.username ?? session.connectionId;
    this.log(`[update] ${who} (${session.client?.platform ?? "?"} pacote ${session.client?.pack ?? "?"}) mandado atualizar para ${version}`);
  }

  /** Versão nova do pacote publicada para `platform`: quem está conectado com uma menor é mandado atualizar. */
  private onPackPublished(platform: string, version: number): void {
    this.log(`[update] ${platform}: versão ${version} publicada`);
    for (const session of this.sessions) {
      if (!session.closing && session.client?.platform === platform && this.outdatedBy(session.client) !== undefined) {
        this.requireUpdate(session, version);
      }
    }
  }

  /** Envia `error` e fecha a conexão com {@link CloseCode.Rejected} (depois de {@link CLOSE_DELAY_MS}). */
  private reject(session: Session, code: ErrorCode, text: ServerText): void {
    this.sendError(session, code, text);
    this.closeSoon(session, CloseCode.Rejected, code);
  }

  /**
   * Fecha a conexão com `code` daqui a {@link CLOSE_DELAY_MS} (dá tempo de o cliente ler a mensagem que explica o
   * motivo) e, até lá, ignora o que ela mandar.
   */
  private closeSoon(session: Session, code: number, reason: string): void {
    session.closing = true;
    setTimeout(() => session.socket.close(code, reason), CLOSE_DELAY_MS).unref();
  }

  /** Escreve no console (se `options.log`), com a hora na frente (para ver quanto tempo passou entre eventos). */
  private log(text: string): void {
    if (this.options.log) console.log(`${new Date().toLocaleTimeString("pt-BR")} ${text}`);
  }
}
