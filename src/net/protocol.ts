import type { CampWalls } from "../sim/movement.js";
import { isAttributeId, type AttributeId } from "../items/attributes.js";
import type { Rarity } from "../items/rarity.js";
import { isStarterWeapon } from "../items/catalog.js";
import { MAX_FUSE_BATCH } from "../items/fusion.js";
import { isColosseumMode, type ArenaBuild, type ColosseumMode } from "../arena/build.js";
import type { ColosseumOutcome } from "../arena/rewards.js";
import { RANKING_CATEGORIES, RANKING_PERIODS, type RankingCategory, type RankingPeriod } from "../progression/ranking.js";
import type { AdminHint } from "../items/adminHints.js";
import { isChatChannel, type ChatChannel } from "../social/chat.js";
import { isTicketKind, type TicketKind, type TicketStatus } from "../social/tickets.js";

/**
 * Contrato de rede cliente ↔ servidor.
 *
 * Transporte: WebSocket, um objeto JSON por mensagem de texto, sempre no formato
 * `{ "type": string, "data": object }`. Posições em metros, rotações em radianos.
 *
 * Fluxo: conectar → autenticar (`register`, `login` ou `resume`) → `auth_ok` → `join` → `welcome` →
 * `input`/`snapshot` (mmo-docs [INFRA-09]).
 *
 * ATENÇÃO: qualquer mudança aqui precisa ser espelhada no cliente
 * (mmo-client/scripts/network/protocol.gd e network.gd) e documentada em mmo-docs [INFRA-04].
 * Mudança incompatível → incremente {@link PROTOCOL_VERSION}.
 */

/**
 * Versão do protocolo. O cliente envia a dele ao autenticar; se for diferente, a conexão é recusada
 * (`version_mismatch`), a não ser que o pacote do cliente esteja desatualizado: aí vai `update_required` (v16).
 * v17: `group_positions` (posição dos membros do grupo longe, para o mapa; mmo-docs [SOC-03]).
 * v18: `tauntSeconds` no {@link AbilityView} (Desafio do cavaleiro provoca os monstros; mmo-docs [JOGO-14]).
 * v34: troca entre jogadores ([SOC-05]): `trade_request`/`trade_answer`/`trade_offer`/`trade_confirm`/`trade_cancel` →
 *   `trade_requested`/`trade_state`/`trade_done`/`trade_notice`; `tradeRequests` na Configuração social.
 * v35: `item_destroy { uid }` (botão Destruir da ficha do item; mmo-docs [JOGO-24]).
 * v36: Loja do Ferreiro ([JOGO-23]): `shop_open`/`shop_buy`/`shop_sell` → `shop`/`shop_result`; `sellPrice` no
 *   ItemView; erro `item_equipped`.
 * v37: Armazém ([JOGO-26]): `storage_put`/`storage_take`/`storage_buy_tab` → `inventory` (com `storage`,
 *   `storageCapacity`, `storageTabCost`); NPC com `service: "storage"`; erro `storage_full`.
 * v38: chat ([SOC-09]): `chat_send { channel, text, to? }` → `chat` / `chat_refused`.
 * v39: Mercado ([JOGO-25]): `market_list`/`market_mine`/`market_sell`/`market_buy`/`market_cancel` → `market_page`/
 *   `market_mine_list`/`market_result`/`market_sold`; NPC com `service: "market"`; erros novos do mercado.
 * v33: busca no Procurar guilda: `guild_list { query }` (nome ou tag; acha também as cheias).
 * v32: procurar guilda e solicitações ([SOC-06]): `guild_list`/`guild_info`/`guild_request`/`guild_request_answer`/
 *   `guild_description`; descrição no `guild_create` e no {@link GuildView}; `requests` na guilda de líder/oficial.
 * v31: rankings ([SOC-07]): `ranking_request { category, period }` → `ranking` (top 100, sua posição, quando vira).
 * v30: guilda ([SOC-06]): `guild_create`/`guild_invite`/`guild_answer`/`guild_leave`/`guild_kick`/`guild_role` →
 *   `guild`/`guild_invited`/`guild_notice`; `player_guild` (tag de um jogador da zona mudou); `guildId`/`guildTag` no
 *   {@link PlayerInfo}; `guildInvites` na Configuração social.
 * v29: perfil ([SOC-08]): `profile` (público/só amigos/ninguém) na Configuração social; `attributes` traz `stats` (XP de
 *   monstros, jogadores mortos, mortes) ou, perfil fechado para quem pediu, só `hidden: true` ({@link HiddenAttributesView}).
 * v28: acampamentos ([JOGO-19]): `resetIn` (segundos até o acampamento voltar) no {@link ChestView} e no evento
 *   `chest`, que também vai quando o relógio começa/muda/para (mapa, [CLI-11]).
 * v27: recuperar senha ([INFRA-13]): `password_reset_request`/`password_reset_confirm` → `password_reset_sent`/
 *   `password_reset_done`, erro `invalid_reset_code`.
 * v26: PvP ([JOGO-22]): `levelsLost` no `death_report` (morte para jogador: −1 nível, moedas para quem matou).
 * v25: tela de morte ([JOGO-21]): `death_report` (perdas e a peça da roleta) e `respawn` (renascer pelo botão).
 * v24: fusão no ferreiro ([JOGO-20]): `fuse`/`fuse_result`, `xp`/`xpNext`/`fusionXp` no ItemView.
 * v23: baús dos acampamentos ([JOGO-19]): `chests` no welcome, evento `chest`, `chest_open`/`chest_take`/`chest_loot`.
 * v40: Loja premium ([JOGO-27]): `premium_open`/`premium_buy`/`premium_pack`/`premium_history` → `premium`/
 *   `premium_result`/`premium_history_list`; `guaranteed` no `upgrade` (pedra garantida); `protected` no
 *   `death_report`; erros `not_enough_diamonds`, `already_owned`, `purchases_unavailable`, `no_upgrade_stone`.
 * v41: Coliseu ([JOGO-28]): `colosseum_open`/`colosseum_queue`/`colosseum_leave`/`colosseum_accept`/`colosseum_decline`/
 *   `colosseum_point`/`colosseum_leave_match` → `colosseum_info`/`colosseum_found`/`colosseum_accept_status`/
 *   `colosseum_cancelled`/`colosseum_state`/`colosseum_result`; `kind`/`arena` no `welcome` (troca de cena pelo
 *   servidor); categorias `colosseum_1x1/2x2/3x3` no ranking; erros `in_colosseum` e `colosseum_*`.
 * v42: arma inicial ([CLI-09]): `weapon` no `choose_body` (uma das `STARTER_WEAPONS`; chega vestida).
 * v43: ataque simples livre ([JOGO-05]): sai a mensagem `attack` (alvo fixo) e o `target` do `me`; o golpe vai como
 *   `cast` com o id do ataque da arma e uma direção; `arc`/`maxTargets` no AbilityView e `arc` no `cast_start`.
 * v44: lobby e mapas ([MUN-06]): `teleport { zone }` (portal → outra zona, resposta = novo `welcome`); `teleports` no
 *   `welcome` (destinos do portal da zona); `wallRadius` no {@link SimParams} (muro redondo do lobby, predição); NPC
 *   com `service: "portal"`; erro `teleport_denied`.
 * v45: estado "Em combate" ([JOGO-33]): `combat` no `me` (segundos que faltam, 0 = fora); erro `in_combat` (troca de
 *   item, troca com jogador, teleporte e telas de serviço recusados em combate).
 * v46: estações novas do lobby ([CRIA-09]): NPC com `service: "alchemy"` (bancada de alquimia) e `"premium"` (Loja
 *   premium).
 * v47: itens empilháveis ([JOGO-34]): `kind`/`count`/`maxStack` no ItemView (`slot` = null em material/poção);
 *   `bag_split { uid, amount }` (divide uma pilha da mochila); erros `not_sellable` e `invalid_amount`.
 * v48: alquimia ([JOGO-34]): `gather_start` → `gather`; `craft` → `craft_result`; `consumable_set`/
 *   `consumable_use` → `consumable_used`; `gatherNodes`/`gatherHidden`/`recipes` no `welcome`; `consumables` no
 *   `inventory`; erros `not_enough_materials`, `already_full`, `gather_unavailable`.
 * v49: tickets ([SOC-10]): `ticket_create`/`ticket_list`/`ticket_staff_list`/`ticket_progress`/`ticket_close` →
 *   `ticket_list`/`ticket_staff_list`/`ticket_result`/`ticket_answered`; `staff` no `auth_ok`; erros `too_many_tickets`,
 *   `ticket_gone`, `invalid_ticket`, `not_staff`.
 * v50: `chest_take_all` ([JOGO-19]): "Pegar tudo" do baú numa mensagem só.
 * v51: mundo em grade 3x3 ([MUN-07]): sai o portal (`teleport`, `teleports` no `welcome`, `service: "portal"`, erro
 *   `teleport_denied`); entram `exits` no `welcome` (arcos/portões: passar andando, resposta = novo `welcome`), o erro
 *   `exit_blocked` (bateu em alguém há pouco ou arco fechado), NPC com `service: "colosseum"` (estande do Coliseu) e
 *   `gather_nodes` (pontos de coleta mudam de lugar para todos; sai o `gatherHidden` do `welcome`).
 * v52: corpos de monstro novos no `body` do NPC ({@link MONSTER_BODY_TYPES}, um por mapa da grade, [JOGO-35]).
 * v53: remake da Loja premium ([JOGO-27], [JOGO-37], [JOGO-38]): `premium` ganha a Vitrine (`showcase`), preço com
 *   desconto (`basePrice`/`discount`), cosméticos, Guarda-roupa, `bagSlots`, `rename` e `guest`; `premium_buy` exige
 *   `expectedPrice` (mudou → `premium_price_changed`); entram `wardrobe_set`, `premium_rename` e `rename_result`;
 *   `cosmetics` no `PlayerInfo` e no evento `look`; `previousNames` no ticket da equipe; erros `username_forbidden`,
 *   `purchase_pending`, `premium_guest`, `cosmetic_not_owned`, `cosmetic_wrong_set`, `username_reserved`,
 *   `rename_cooldown`, `rename_blocked`, `same_username`.
 * v54: idiomas ([CLI-16], [INFRA-15]): `error` e os avisos `group_notice`/`friend_notice`/`guild_notice`/`trade_notice`
 *   ganham `key` + `params` (o `message` em português continua, para cliente velho); pacotes de Diamantes com
 *   `prices` por moeda (sai o `priceLabel`); `itemId`/`count` em `market_result`/`market_sold`; `id` no histórico da
 *   Loja; `kind` no NPC; `killerKind` na tela de morte.
 * v55: pedras de melhoria ([JOGO-39]): `guaranteed` no `upgrade` vira `stone` (itemId do rubi); rubis e fragmentos
 *   são empilháveis comuns (receitas da Bancada de alquimia no `recipes`).
 * v60: castelos das guildas ([JOGO-29]): cliente→servidor `castle_capture`, `castle_capture_cancel`, `castle_take_bag`,
 *   `bag_pickup`, `bag_pickup_cancel` (sem payload); servidor→cliente `castle_state` (dono, cavaleiros, bandeira, capturas, baú),
 *   `bag_state` (quem carrega, bolsas no chão, raio do círculo, a bolsa e a barra de pegar de quem recebe) e `bag_notice`
 *   (avisos da bolsa); erros `castle_no_guild`, `castle_not_owner`, `castle_denied`, `bag_busy`, `bag_blocked`; `boxes`
 *   (paredes retas do castelo) em `sim.walls` do `welcome`; B recusado e Teleporte recusado com a bolsa.
 * v59: tutorial da primeira entrada ([JOGO-40]): `tutorial_ack` (cliente: terminou um passo que só ele vê) e `tutorial`
 *   (servidor: passo atual, mandado ao entrar na zona e a cada passo concluído).
 * v58: voltar ao lobby ([MUN-08]): `recall` (tecla B, ritual de 8 s parado e fora de combate) e os eventos `recall_start` /
 *   `recall_cancel`; no fim o jogador renasce no centro do lobby (novo `welcome`).
 * v57: Coliseu com o corpo de verdade ([JOGO-28]): `colosseum_queue` sem `build` (vai quem veste), some `colosseum_point`,
 *   entra `colosseum_ready` (arena carregada) e a fase `loading` (30 s; passou, partida cancelada) antes da contagem `prep`
 *   e o erro `colosseum_no_choices`; `colosseum_state` sem `choicesLeft` e `pieces`; `build` do placar = conjunto de cada
 *   peça vestida ("" = sem peça).
 * v63: ajuda dos comandos do admin ([JOGO-43]): `admin_hint { text }` → `admin_hint` (partes, exemplo, sugestões; só admin,
 *   os outros são ignorados) e `admin` no `auth_ok`.
 * v62: Modo Horda ([JOGO-42]): `horde_open`/`horde_queue`/`horde_leave`/`horde_accept`/`horde_decline`/`horde_ready`/`horde_vote`/
 *   `horde_bag_open` → `horde_info`/`horde_found`/`horde_accept_status`/`horde_cancelled`/`horde_state`/`horde_result`/
 *   `horde_bag_result`; `welcome.kind` `"horde"` com `horde: { radius }`; item `kind` `"bag"` (Sacola de horda +N, id
 *   `horde_bag_<N>`); categoria `horde` no ranking; erros `in_horde` e `horde_*`; o grupo não tem mais limite de membros
 *   (some `group_full` das recusas).
 * v61: `castle_state.nextPayoutIn` (segundos até a próxima bolsa de 3 h do castelo, `null` = relógio parado, [JOGO-29]) e
 *   `bag_notice.kind` `attacked` (aviso de ataque ao castelo da guilda).
 * v56: mochila livre ([CLI-10]): `pos` (vaga) em cada item da mochila do `inventory`; `bag_move` passa a usar vagas (com
 *   buracos) e entra `bag_sort` ("Organizar").
 * v22: snapshot por diferença (só o que mudou, `gone`, `me` parcial), posição em cm, eventos só perto, limite da
 *   multidão ({@link SnapshotData}, mmo-docs [INFRA-11]).
 */
export const PROTOCOL_VERSION = 63;

/** Tipos de mensagem cliente → servidor. */
export const ClientMessageType = {
  /** Cria conta (username, e-mail, senha). Payload: {@link RegisterData}. */
  Register: "register",
  /** Entra com username OU e-mail + senha. Payload: {@link LoginData}. */
  Login: "login",
  /** Entra com o token de sessão salvo no aparelho. Payload: {@link ResumeData}. */
  Resume: "resume",
  /** Encerra a sessão deste aparelho (o token deixa de valer) e fecha a conexão. Payload: `{}`. */
  Logout: "logout",
  /**
   * Esqueci a senha ([INFRA-13]): manda um código para o e-mail da conta (username ou e-mail). Antes de autenticar.
   * Payload: {@link PasswordResetRequestData}. Resposta: sempre {@link ServerMessageType.PasswordResetSent}.
   */
  PasswordResetRequest: "password_reset_request",
  /**
   * Troca a senha com o código do e-mail. Payload: {@link PasswordResetConfirmData}. Resposta:
   * {@link ServerMessageType.PasswordResetDone} ou erro `invalid_reset_code` / `invalid_password`.
   */
  PasswordResetConfirm: "password_reset_confirm",
  /**
   * Sinal de vida do celular parado ([INFRA-12]): mensagem vazia a cada ~100 ms quando não manda passos, para o Wi-Fi do
   * Android não entrar em economia de energia (que entrega os snapshots em lotes e faz os outros andarem aos trancos).
   * O servidor só ignora. ATENÇÃO: enviado por mmo-client/scripts/network/network.gd (`_keep_radio_awake`).
   */
  KeepAlive: "ka",
  /**
   * Escolhe o corpo do personagem (uma vez só, na primeira entrada; vale para sempre). Payload: {@link ChooseBodyData}.
   * Ver mmo-docs [INFRA-07].
   */
  ChooseBody: "choose_body",
  /** Pede para entrar numa zona (exige estar autenticado e ter escolhido o corpo). Payload: {@link JoinData}. */
  Join: "join",
  /**
   * Intenção de movimento de UM tick (não a posição: o servidor é a autoridade e simula).
   * Payload: {@link InputData}. Ver mmo-docs [INFRA-09].
   */
  Input: "input",
  /** Veste um item da mochila (o do slot volta para a mochila). Payload: {@link EquipData}. */
  Equip: "equip",
  /** Tira o item de um slot para a mochila (no fim, ou na vaga onde foi solto). Payload: {@link UnequipData}. */
  Unequip: "unequip",
  /** Organiza a mochila: troca o item de uma vaga com o de outra ([CLI-10]). Payload: {@link BagMoveData}. */
  BagMove: "bag_move",
  /** "Organizar" a mochila: junta pilhas iguais, ordena e tira os buracos ([CLI-10]). Sem payload. */
  BagSort: "bag_sort",
  /** Divide uma pilha da mochila: tira `amount` unidades para uma vaga nova ([JOGO-34]). Payload: {@link BagSplitData}. */
  BagSplit: "bag_split",
  /** Destrói um item para sempre (botão Destruir da ficha, [JOGO-24]). Payload: {@link ItemDestroyData}. */
  ItemDestroy: "item_destroy",
  /** Começa a coletar um ponto do mapa (segurar "Coletar", [JOGO-34]). Payload: {@link GatherStartData}. Resposta: `gather`. */
  GatherStart: "gather_start",
  /**
   * Faz uma receita na Fornalha (aba do Ferreiro) ou na Bancada de alquimia ([JOGO-34]). Payload: {@link CraftData}.
   * Resposta: `inventory` + `craft_result`.
   */
  Craft: "craft",
  /** Põe uma poção numa carta de consumível da HUD (ou esvazia, [JOGO-34]). Payload: {@link ConsumableSetData}. */
  ConsumableSet: "consumable_set",
  /** Bebe a poção da carta de consumível. Payload: {@link ConsumableUseData}. Resposta: `inventory` + `consumable_used`. */
  ConsumableUse: "consumable_use",
  /** Abre a aba Loja do Ferreiro ([JOGO-23]): pede a lista do que está à venda. Sem payload. Resposta: `shop`. */
  ShopOpen: "shop_open",
  /** Compra uma peça +0 na Loja do Ferreiro. Payload: {@link ShopBuyData}. Resposta: `shop_result` + `inventory`. */
  ShopBuy: "shop_buy",
  /** Vende um item da mochila na Loja do Ferreiro. Payload: {@link ShopSellData}. Resposta: `shop_result` + `inventory`. */
  ShopSell: "shop_sell",
  /** Guarda um item da mochila no Armazém ([JOGO-26]). Payload: {@link ItemDestroyData} ({ uid }). Resposta: `inventory`. */
  StoragePut: "storage_put",
  /** Tira um item do Armazém para a mochila. Payload: { uid }. Resposta: `inventory`. */
  StorageTake: "storage_take",
  /** Compra mais uma aba de 20 espaços no Armazém. Sem payload. Resposta: `inventory` (moedas no snapshot). */
  StorageBuyTab: "storage_buy_tab",
  /** Manda uma mensagem no chat ([SOC-09]). Payload: {@link ChatSendData}. Resposta: `chat` (cópia) ou `chat_refused`. */
  ChatSend: "chat_send",
  /** Pede a ajuda de digitação de um comando do admin ([JOGO-43]). Payload: {@link AdminHintRequestData}. Resposta: `admin_hint`. */
  AdminHint: "admin_hint",
  /** Busca no Mercado ([JOGO-25]). Payload: {@link MarketListData}. Resposta: `market_page`. */
  MarketList: "market_list",
  /** Meus anúncios no Mercado. Sem payload. Resposta: `market_mine_list`. */
  MarketMine: "market_mine",
  /** Anuncia um item da mochila. Payload: {@link MarketSellData}. Resposta: `market_result` + `inventory`. */
  MarketSell: "market_sell",
  /** Compra um anúncio. Payload: { listingId }. Resposta: `market_result` + `inventory`. */
  MarketBuy: "market_buy",
  /** Cancela (ativo) ou retira (vencido) o seu anúncio: item e taxa voltam. Payload: { listingId }. */
  MarketCancel: "market_cancel",
  /** Abre um ticket ([SOC-10]). Payload: {@link TicketCreateData}. Resposta: `ticket_result` + `ticket_list`. */
  TicketCreate: "ticket_create",
  /** Meus tickets. Sem payload. Resposta: `ticket_list` (e marca as respostas como vistas). */
  TicketList: "ticket_list",
  /** Todos os tickets (só equipe: moderador/admin). Sem payload. Resposta: `ticket_staff_list` ou erro `not_staff`. */
  TicketStaffList: "ticket_staff_list",
  /** Equipe marca um ticket "Em andamento". Payload: {@link TicketRefData}. Resposta: `ticket_result` + `ticket_staff_list`. */
  TicketProgress: "ticket_progress",
  /** Equipe fecha com a resposta final. Payload: {@link TicketCloseData}. Resposta: `ticket_result` + `ticket_staff_list`. */
  TicketClose: "ticket_close",
  /**
   * Tenta melhorar um item no ferreiro (perto dele, com moedas, [JOGO-16]). Payload: {@link UpgradeData}.
   * Resposta: {@link ServerMessageType.UpgradeResult} (+ `inventory` se subiu de nível) ou erro.
   */
  Upgrade: "upgrade",
  /**
   * Terminou um passo do tutorial que só o cliente enxerga (andar, chegar nas estações; [JOGO-40]). Payload:
   * {@link TutorialAckData}. Só vale se for o passo atual; o servidor ainda confere a distância das estações.
   */
  TutorialAck: "tutorial_ack",
  /**
   * Abre o baú de um acampamento (perto dele e aberto, [JOGO-19]). Payload: {@link ChestRequestData}. Resposta:
   * {@link ServerMessageType.ChestLoot} com o que sobrou para você, ou erro.
   */
  ChestOpen: "chest_open",
  /**
   * Funde um item em outro igual no ferreiro (perto dele, [JOGO-20]). Payload: {@link FuseData}. Resposta:
   * {@link ServerMessageType.FuseResult} + `inventory`, ou erro.
   */
  Fuse: "fuse",
  /** Tela de morte → "Renascer" ([JOGO-21]): renasce no spawn agora (sem esperar o automático). Sem payload. */
  Respawn: "respawn",
  /** Voltar ao lobby (tecla B, [MUN-08]): começa o ritual. */
  Recall: "recall",
  /** Começa a capturar a bandeira do castelo do mapa ([JOGO-29]): 30 s sem dano perto dela. Sem payload. */
  CastleCapture: "castle_capture",
  /** Desiste da captura da bandeira. Sem payload. */
  CastleCaptureCancel: "castle_capture_cancel",
  /** Abre o baú do castelo (guilda dona, perto dele) e leva a bolsa mais antiga. Sem payload. */
  CastleTakeBag: "castle_take_bag",
  /** Começa a pegar a bolsa do chão mais perto (10 s parado). Sem payload. */
  BagPickup: "bag_pickup",
  /** Desiste de pegar a bolsa do chão. Sem payload. */
  BagPickupCancel: "bag_pickup_cancel",
  /**
   * Pega um item/moedas do baú. Payload: {@link ChestTakeData}. Resposta: `chest_loot` atualizado (+ `inventory` se foi
   * item; as moedas vêm no `me` do snapshot), ou erro (`bag_full` deixa o item no baú).
   */
  ChestTake: "chest_take",
  /**
   * "Pegar tudo" do baú (v50, [JOGO-19]). Payload: {@link ChestRequestData}. Pega as moedas e os itens que couberem na
   * mochila; resposta: um `chest_loot` com o que sobrou (+ `inventory`) e, se algo não coube, o erro `bag_full`.
   */
  ChestTakeAll: "chest_take_all",
  /**
   * Lança uma habilidade (carta) vestida ou o ataque simples (o `abilityId` do ataque da arma, mira "direction":
   * golpe livre na direção, sem alvo fixo, [JOGO-05]). Payload: {@link CastData}. Ver mmo-docs [JOGO-06].
   */
  Cast: "cast",
  /**
   * Pede os atributos de outro jogador da zona (Menu → Jogadores Próximos → Atributos, mmo-docs [SOC-02]).
   * Payload: {@link InspectData}. Resposta: {@link ServerMessageType.Attributes} ou erro `player_not_found`.
   */
  Inspect: "inspect",
  /**
   * Convida um jogador da zona para o seu grupo (mmo-docs [SOC-03]). Sem grupo, o grupo nasce quando ele aceitar
   * (você é o líder); com grupo, só o líder convida. Payload: {@link GroupTargetData}.
   */
  GroupInvite: "group_invite",
  /** Responde a um convite de grupo recebido ({@link ServerMessageType.GroupInvited}). Payload: {@link GroupAnswerData}. */
  GroupAnswer: "group_answer",
  /** Líder expulsa um membro do grupo. Payload: {@link GroupTargetData}. */
  GroupKick: "group_kick",
  /** Sai do grupo em que está. Payload: `{}`. */
  GroupLeave: "group_leave",
  /**
   * Pede amizade a um jogador online (ou fake de teste), mmo-docs [SOC-04]. Payload: {@link FriendTargetData}.
   * Resposta: o pedido chega ao outro ({@link ServerMessageType.FriendRequested}), ou recusa (`error`).
   */
  FriendRequest: "friend_request",
  /** Responde a um pedido de amizade recebido ({@link ServerMessageType.FriendRequested}). Payload: {@link FriendAnswerData}. */
  FriendAnswer: "friend_answer",
  /** Desfaz uma amizade (dos dois lados). Payload: {@link FriendTargetData}. */
  FriendRemove: "friend_remove",
  /** Muda a Configuração social (salva na conta, vale na hora). Payload: {@link SocialSettings}. */
  SocialSettings: "social_settings",
  /** Cria uma guilda e vira o líder (custa {@link GUILD_CREATE_COST} moedas, [SOC-06]). Payload: {@link GuildCreateData}. */
  GuildCreate: "guild_create",
  /** Convida um jogador online para a SUA guilda (líder/oficial). Payload: {@link GuildTargetData}. */
  GuildInvite: "guild_invite",
  /** Responde a um convite de guilda ({@link ServerMessageType.GuildInvited}). Payload: {@link GuildAnswerData}. */
  GuildAnswer: "guild_answer",
  /** Sai da guilda (por vontade própria: 1 h sem aceitar convite de guilda). Payload: `{}`. */
  GuildLeave: "guild_leave",
  /** Expulsa um membro (líder: qualquer um; oficial: só membro comum). Payload: {@link GuildTargetData}. */
  GuildKick: "guild_kick",
  /** Líder promove a oficial / rebaixa a membro. Payload: {@link GuildRoleData}. */
  GuildRole: "guild_role",
  /**
   * Lista as guildas (Procurar guilda, [SOC-06]). Payload: {@link GuildListRequestData} (`query` vazia = as que aceitam
   * gente; com texto = busca por nome/tag, cheias incluídas). Resposta: {@link ServerMessageType.GuildList}.
   */
  GuildList: "guild_list",
  /** Ficha de uma guilda (Procurar guilda). Payload: {@link GuildIdData}. Resposta: {@link ServerMessageType.GuildInfo}. */
  GuildInfo: "guild_info",
  /** Pede para entrar numa guilda (líder/oficial aceita depois). Payload: {@link GuildIdData}. */
  GuildRequest: "guild_request",
  /** Líder/oficial aceita ou recusa um pedido para entrar. Payload: {@link GuildRequestAnswerData}. */
  GuildRequestAnswer: "guild_request_answer",
  /** Líder troca a descrição da guilda. Payload: {@link GuildDescriptionData}. */
  GuildDescription: "guild_description",
  /** Pede uma tabela de ranking ([SOC-07]). Payload: {@link RankingRequestData}. Resposta: {@link ServerMessageType.Ranking}. */
  RankingRequest: "ranking_request",
  /**
   * Pede para trocar com um jogador a até {@link TRADE_RANGE} m ([SOC-05]). Payload: {@link TradeTargetData}. O outro
   * recebe {@link ServerMessageType.TradeRequested}; a resposta volta como `trade_state` (aceitou) ou `trade_notice`.
   */
  TradeRequest: "trade_request",
  /** Responde a um pedido de troca recebido. Payload: {@link TradeAnswerData}. */
  TradeAnswer: "trade_answer",
  /** Troca a SUA oferta inteira (itens da mochila + moedas); zera as confirmações dos dois. Payload: {@link TradeOfferData}. */
  TradeOffer: "trade_offer",
  /** Confirma a troca como está (só {@link TRADE_CONFIRM_DELAY_SECONDS} s depois da última mudança). Payload: `{}`. */
  TradeConfirm: "trade_confirm",
  /** Fecha a janela de troca (cancela para os dois). Payload: `{}`. */
  TradeCancel: "trade_cancel",
  /** Abre o Menu → Loja premium ([JOGO-27]). Sem payload. Resposta: `premium`. */
  PremiumOpen: "premium_open",
  /** Compra um produto da Loja com Diamantes. Payload: {@link PremiumBuyData}. Resposta: `premium_result` + `premium`. */
  PremiumBuy: "premium_buy",
  /**
   * Compra um pacote de Diamantes. Hoje só a compra de TESTE (servidor com `PREMIUM_TEST_PURCHASES=1`); a da loja do
   * celular (com recibo) é a etapa 2 ([INFRA-14]). Payload: {@link PremiumPackData}. Resposta: `premium_result` + `premium`.
   */
  PremiumPack: "premium_pack",
  /** Pede o histórico de compras da Loja. Sem payload. Resposta: `premium_history_list`. */
  PremiumHistory: "premium_history",
  /**
   * Muda o Guarda-roupa ([JOGO-37]): skin de conjunto/arma de um conjunto, aura ou rastro. Payload: {@link WardrobeSetData}.
   * Resposta: `premium` (e o evento `look` para todos, se o visual efetivo mudar).
   */
  WardrobeSet: "wardrobe_set",
  /**
   * Troca o nome ([JOGO-38]) pagando com Diamantes. Payload: {@link PremiumRenameData}.
   * Resposta: `premium_result` + `rename_result` + `premium` (ou `premium_price_changed` / erro, sem cobrar).
   */
  PremiumRename: "premium_rename",
  /** Abre o Menu → Eventos → Horda ([JOGO-42]). Sem payload. Resposta: `horde_info`. */
  HordeOpen: "horde_open",
  /** Entra na fila da Horda (solo ou o grupo inteiro, só o líder puxa; só no lobby). Sem payload. Resposta: `horde_info`. */
  HordeQueue: "horde_queue",
  /** Sai da fila da Horda (na janela de aceite cancela a partida de todos, sem punição). Sem payload. Resposta: `horde_info`. */
  HordeLeave: "horde_leave",
  /** Aceita a partida encontrada da Horda. Sem payload. */
  HordeAccept: "horde_accept",
  /** Recusa a partida encontrada da Horda (cancela para todos, sem punição). Sem payload. */
  HordeDecline: "horde_decline",
  /** A arena da Horda abriu no cliente (cena pronta). Sem payload. */
  HordeReady: "horde_ready",
  /** Voto da votação "sair ou ficar" (hordas 5, 10, 15...). Payload: {@link HordeVoteData}. */
  HordeVote: "horde_vote",
  /** Abre uma Sacola de horda da mochila (só fora da arena). Payload: {@link ItemDestroyData} ({ uid }). Resposta: `horde_bag_result` e `inventory`. */
  HordeBagOpen: "horde_bag_open",
  /** Abre o Menu → Coliseu ([JOGO-28]). Sem payload. Resposta: `colosseum_info`. */
  ColosseumOpen: "colosseum_open",
  /** Entra na fila do Coliseu (só nas pedras da praça). Payload: {@link ColosseumQueueData}. Resposta: `colosseum_info`. */
  ColosseumQueue: "colosseum_queue",
  /** Sai da fila (na janela de aceite conta como recusa). Sem payload. Resposta: `colosseum_info`. */
  ColosseumLeave: "colosseum_leave",
  /** Aceita a partida encontrada (idempotente). Sem payload. */
  ColosseumAccept: "colosseum_accept",
  /** Recusa a partida encontrada. Sem payload. */
  ColosseumDecline: "colosseum_decline",
  /** A arena terminou de carregar no cliente (a contagem 3-2-1 começa quando todos mandam). Sem payload. */
  ColosseumReady: "colosseum_ready",
  /** Botão "Sair da partida" (abandono). Sem payload. */
  ColosseumLeaveMatch: "colosseum_leave_match",
} as const;

/** Tipos de mensagem servidor → cliente. */
export const ServerMessageType = {
  /** Autenticação aceita: quem é o jogador e o token de sessão a guardar. */
  AuthOk: "auth_ok",
  /** "Se a conta existe, mandamos o código" (não diz se existe, [INFRA-13]). Payload: `{}`. */
  PasswordResetSent: "password_reset_sent",
  /** Senha trocada; todas as sessões da conta foram encerradas. O cliente entra com a senha nova. Payload: `{}`. */
  PasswordResetDone: "password_reset_done",
  /** Corpo escolhido e salvo (resposta ao `choose_body`); o cliente já pode mandar `join`. */
  BodyChosen: "body_chosen",
  /** Entrada na zona aceita: tick, parâmetros da simulação e todos os jogadores (inclusive o próprio). */
  Welcome: "welcome",
  /** Outro jogador entrou na zona. */
  PlayerJoined: "player_joined",
  /** Um jogador saiu da zona. */
  PlayerLeft: "player_left",
  /** Estado da zona a cada tick de simulação, com o último input processado de quem recebe. */
  Snapshot: "snapshot",
  /** Inventário completo (vestido + mochila) com o que cada item faz. Vem após o `auth_ok` e a cada troca. */
  Inventory: "inventory",
  /** Resultado de uma tentativa de melhoria no ferreiro ([JOGO-16]). Payload: {@link UpgradeResultData}. */
  UpgradeResult: "upgrade_result",
  /** O que sobrou para você num baú de acampamento ([JOGO-19]). Payload: {@link ChestLootData}. */
  ChestLoot: "chest_loot",
  /** Resultado de uma fusão no ferreiro ([JOGO-20]). Payload: {@link FuseResultData}. */
  FuseResult: "fuse_result",
  /** Coleta ([JOGO-34]): começou, terminou (item na mochila), mochila cheia ou cancelou. Payload: {@link GatherData}. */
  Gather: "gather",
  /**
   * Os pontos de coleta da zona mudaram ([JOGO-34]: alguém coletou um, ou um voltou em outro lugar): a lista inteira dos
   * que estão no chão agora (vai para toda a zona). Payload: {@link GatherNodesData}.
   */
  GatherNodes: "gather_nodes",
  /** Passo atual do tutorial da primeira entrada ([JOGO-40]). Payload: {@link TutorialData}. */
  Tutorial: "tutorial",
  /** Craft feito ([JOGO-34]): o que saiu. Payload: {@link CraftResultData}. */
  CraftResult: "craft_result",
  /** Bebeu a poção ([JOGO-34]): começa a recarga da carta. Payload: {@link ConsumableUsedData}. */
  ConsumableUsed: "consumable_used",
  /** O que a Loja do Ferreiro vende ([JOGO-23]). Payload: {@link ShopData}. */
  Shop: "shop",
  /** Mensagem do chat ([SOC-09]). Payload: {@link ChatData}. */
  Chat: "chat",
  /** Uma página da busca no Mercado ([JOGO-25]). Payload: {@link MarketPageData}. */
  MarketPage: "market_page",
  /** Seus anúncios (ativos, vencidos, vendidos). Payload: {@link MarketMineData}. */
  MarketMineList: "market_mine_list",
  /** Anúncio/compra/cancelamento feito. Payload: {@link MarketResultData}. */
  MarketResult: "market_result",
  /** Um item seu vendeu (ao vivo ou ao entrar). Payload: {@link MarketSoldData}. */
  MarketSold: "market_sold",
  /** Meus tickets ([SOC-10]). Payload: {@link TicketListData}. */
  TicketList: "ticket_list",
  /** Todos os tickets, para a equipe. Payload: {@link TicketStaffListData}. */
  TicketStaffList: "ticket_staff_list",
  /** Ticket aberto / marcado em andamento / fechado. Payload: {@link TicketResultData}. */
  TicketResult: "ticket_result",
  /** Um ticket seu foi respondido (ao vivo ou ao entrar). Payload: {@link TicketAnsweredData}. */
  TicketAnswered: "ticket_answered",
  /** Sua mensagem não foi enviada ([SOC-09]). Payload: {@link ChatRefusedData}. */
  ChatRefused: "chat_refused",
  /** Ajuda de digitação do comando do admin ([JOGO-43]). Payload: {@link AdminHint}. */
  AdminHint: "admin_hint",
  /** Compra/venda feita na Loja do Ferreiro. Payload: {@link ShopResultData}. As moedas vêm no `me` do snapshot. */
  ShopResult: "shop_result",
  /** Você morreu ([JOGO-21]): o que perdeu e a peça da roleta. Payload: {@link DeathReportData}. Só para quem morreu. */
  DeathReport: "death_report",
  /** Atributos de um jogador (resposta ao `inspect`; o snapshot não leva isso). Payload: {@link AttributesData}. */
  Attributes: "attributes",
  /**
   * Estado do SEU grupo (mmo-docs [SOC-03]): vai a todos os membros a cada mudança (entrou, saiu, líder novo, alguém
   * subiu de nível); `group: null` = você não está (mais) em grupo. Payload: {@link GroupData}.
   */
  Group: "group",
  /** Alguém convidou você para o grupo dele (janela Aceitar/Recusar). Payload: {@link GroupInvitedData}. */
  GroupInvited: "group_invited",
  /** Aviso pequeno sobre o grupo ("X aceitou o convite", "X saiu do grupo"...). Payload: {@link GroupNoticeData}. */
  GroupNotice: "group_notice",
  /**
   * Onde estão os membros do SEU grupo que ficaram FORA da sua área de interesse (mmo-docs [SOC-03], [CLI-11]): para
   * o mapa do Menu mostrar o grupo mesmo longe. Só para quem está em grupo, a {@link GROUP_POSITIONS_HZ} Hz, e só
   * quando há membro longe (quem está perto já vem no `snapshot`). Payload: {@link GroupPositionsData} (v17).
   */
  GroupPositions: "group_positions",
  /**
   * Sua lista de amigos com online/offline (mmo-docs [SOC-04]): após o `auth_ok`, no `join` e a cada mudança (amigo
   * novo, removido, entrou ou saiu do servidor). Payload: {@link FriendsData}.
   */
  Friends: "friends",
  /** Alguém pediu sua amizade (janela Aceitar/Recusar). Payload: {@link FriendRequestedData}. */
  FriendRequested: "friend_requested",
  /** Aviso pequeno sobre amizade ("X aceitou o pedido de amizade"...). Payload: {@link FriendNoticeData}. */
  FriendNotice: "friend_notice",
  /** Configuração social salva (resposta ao `social_settings`). Payload: {@link SocialSettings}. */
  SocialSettings: "social_settings",
  /**
   * A SUA guilda (mmo-docs [SOC-06]): após o `auth_ok` e a cada mudança (entrou, saiu, cargo, membro online/offline,
   * subiu de nível); `guild: null` = sem guilda. Payload: {@link GuildData}.
   */
  Guild: "guild",
  /** Alguém convidou você para a guilda dele (janela Aceitar/Recusar). Payload: {@link GuildInvitedData}. */
  GuildInvited: "guild_invited",
  /** Aviso pequeno sobre a guilda ("X entrou na guilda"...). Payload: {@link GuildNoticeData}. */
  GuildNotice: "guild_notice",
  /**
   * A guilda de um jogador da zona mudou (entrou, saiu, criou): a todos da zona, para a tag no nome e a cor de
   * guildeiro. Payload: {@link PlayerGuildData}.
   */
  PlayerGuild: "player_guild",
  /**
   * Estado do castelo do mapa ([JOGO-29]): ao entrar no mapa e a cada mudança. Payload: {@link CastleStateData}.
   * Só os mapas com castelo mandam.
   */
  CastleState: "castle_state",
  /** Bolsas do castelo na zona: quem carrega, as do chão e o círculo de PvP ([JOGO-29]). Payload: {@link BagStateData}. */
  BagState: "bag_state",
  /** Aviso da bolsa (soltou, entregou). Payload: {@link BagNoticeData}. */
  BagNotice: "bag_notice",
  /** Guildas que aceitam gente, da mais cheia para a mais vazia (resposta ao `guild_list`). Payload: {@link GuildListData}. */
  GuildList: "guild_list",
  /** Ficha de uma guilda (resposta ao `guild_info`). Payload: {@link GuildInfoView}. */
  GuildInfo: "guild_info",
  /** Uma tabela de ranking (resposta ao `ranking_request`, [SOC-07]). Payload: {@link RankingData}. */
  Ranking: "ranking",
  /** Alguém quer trocar com você ([SOC-05]; janela Aceitar/Recusar). Payload: {@link TradeRequestedData}. */
  TradeRequested: "trade_requested",
  /**
   * Estado da SUA troca aberta (vai aos dois a cada mudança: ofertas, confirmações, contagem). Payload:
   * {@link TradeStateData}.
   */
  TradeState: "trade_state",
  /** A troca aconteceu (logo depois vêm `inventory` e as moedas novas no `me`). Payload: {@link TradeDoneData}. */
  TradeDone: "trade_done",
  /**
   * Aviso de troca (recusou, expirou, ocupado, cancelada, longe, levou dano, saiu): a janela de troca fecha, se aberta.
   * Payload: {@link TradeNoticeData}.
   */
  TradeNotice: "trade_notice",
  /**
   * Há um pacote do jogo mais novo para a plataforma do cliente (mmo-docs [INFRA-08]): vai no lugar do `auth_ok` (cliente
   * que entra com pacote velho) ou a quem já está jogando quando uma versão nova é publicada. Logo depois o servidor fecha
   * com {@link CloseCode.UpdateRequired}; o cliente baixa a versão nova sozinho e entra de novo. Payload:
   * {@link UpdateRequiredData}.
   *
   * ATENÇÃO: contrato ESTÁVEL entre versões do protocolo (é o que tira um cliente velho da versão velha): nunca mudar
   * o nome nem o formato. Lido em mmo-client/scripts/network/network.gd.
   */
  UpdateRequired: "update_required",
  /** Pedido recusado ou mensagem inválida. Ver {@link ErrorCode}. */
  Error: "error",
  /** Saldo, efeitos ativos, produtos e pacotes da Loja premium ([JOGO-27]). Payload: {@link PremiumData}. */
  Premium: "premium",
  /** Compra feita na Loja premium (pacote ou produto). Payload: {@link PremiumResultData}. */
  PremiumResult: "premium_result",
  /** Histórico de compras da Loja premium. Payload: {@link PremiumHistoryData}. */
  PremiumHistoryList: "premium_history_list",
  /**
   * O preço mostrado mudou (oferta da Vitrine virou entre os toques): nada foi cobrado; confirme de novo com o preço
   * atual. Payload: {@link PremiumPriceChangedData}. Vem depois de um `premium` atualizado.
   */
  PremiumPriceChanged: "premium_price_changed",
  /** O nome foi trocado ([JOGO-38]): o novo username (também o login). Payload: {@link RenameResultData}. */
  RenameResult: "rename_result",
  /**
   * Monstros que entraram ou saíram da arena da Horda depois do `welcome` ([JOGO-42]). Payload: {@link NpcSyncData}. O cliente
   * só conhece os NPCs do `welcome` e deste aviso.
   */
  NpcSync: "npc_sync",
  /** Tela da Horda ([JOGO-42]): se você está na fila e quantos esperam. Payload: {@link HordeInfoData}. */
  HordeInfo: "horde_info",
  /** "Partida encontrada" da Horda — Aceitar / Recusar. Payload: {@link HordeFoundData}. */
  HordeFound: "horde_found",
  /** Quantos já aceitaram a partida encontrada da Horda. Payload: {@link HordeAcceptStatusData}. */
  HordeAcceptStatus: "horde_accept_status",
  /** A partida encontrada da Horda caiu (sem punição). Payload: {@link HordeCancelledData}. */
  HordeCancelled: "horde_cancelled",
  /** Fase, horda, monstros vivos, contagem e votação da partida da Horda. Payload: {@link HordeStateData}. */
  HordeState: "horde_state",
  /** Fim da partida da Horda para você: resultado e prêmio. Payload: {@link HordeResultData}. */
  HordeResult: "horde_result",
  /** O que uma Sacola de horda aberta deu. Payload: {@link HordeBagResultData}. */
  HordeBagResult: "horde_bag_result",
  /** Tela do Coliseu ([JOGO-28]): ranking por modo, Pontos, bloqueio, fila. Payload: {@link ColosseumInfoData}. */
  ColosseumInfo: "colosseum_info",
  /** "Partida encontrada — Aceitar / Recusar". Payload: {@link ColosseumFoundData}. */
  ColosseumFound: "colosseum_found",
  /** Quantos já aceitaram a partida encontrada. Payload: {@link ColosseumAcceptStatusData}. */
  ColosseumAcceptStatus: "colosseum_accept_status",
  /** A partida encontrada caiu (alguém recusou/não respondeu). Payload: {@link ColosseumCancelledData}. */
  ColosseumCancelled: "colosseum_cancelled",
  /** Fase, round, placar, tempo e escolhas restantes da partida. Payload: {@link ColosseumStateData}. */
  ColosseumState: "colosseum_state",
  /** Fim da partida para você: resultado e prêmio. Payload: {@link ColosseumResultData}. */
  ColosseumResult: "colosseum_result",
} as const;

/** Códigos enviados em {@link ServerMessageType.Error}. */
export const ErrorCode = {
  /** JSON inválido, tipo desconhecido ou payload fora do formato. A conexão continua. */
  BadMessage: "bad_message",
  /** Versão do protocolo diferente da do servidor. A conexão é fechada. */
  VersionMismatch: "version_mismatch",
  /** Username fora das regras (3–16 caracteres: letras, números, `_`). A conexão continua. */
  InvalidUsername: "invalid_username",
  /** E-mail com formato inválido. A conexão continua. */
  InvalidEmail: "invalid_email",
  /** Senha fora das regras (8–72 caracteres). A conexão continua. */
  InvalidPassword: "invalid_password",
  /** Username já usado (sem diferenciar maiúsculas). A conexão continua. */
  UsernameTaken: "username_taken",
  /** Username proibido (Admin, GM, Suporte, Moderador, Patara…, `src/accounts/names.ts`), no cadastro e na troca de nome. */
  UsernameForbidden: "username_forbidden",
  /** E-mail já usado. A conexão continua. */
  EmailTaken: "email_taken",
  /** Login: usuário/e-mail ou senha errados (sem dizer qual). A conexão continua. */
  InvalidCredentials: "invalid_credentials",
  /** Token de sessão desconhecido ou encerrado: o cliente apaga o token e mostra o login. A conexão continua. */
  InvalidSession: "invalid_session",
  /** Código de recuperar senha errado, vencido ou queimado (ou conta inexistente; não diz qual). A conexão continua. */
  InvalidResetCode: "invalid_reset_code",
  /** Tentativas de autenticação demais nesta conexão. A conexão é fechada. */
  TooManyAttempts: "too_many_attempts",
  /** Autenticar de novo numa conexão já autenticada. A conexão continua. */
  AlreadyAuthenticated: "already_authenticated",
  /** `join`/`input` antes de autenticar. A conexão continua. */
  NotAuthenticated: "not_authenticated",
  /** Zona inexistente. A conexão é fechada. */
  UnknownZone: "unknown_zone",
  /** Zona lotada. A conexão é fechada. */
  ZoneFull: "zone_full",
  /** `join` repetido na mesma conexão. A conexão continua. */
  AlreadyJoined: "already_joined",
  /** `equip` de item que não está na mochila. A conexão continua. */
  ItemNotFound: "item_not_found",
  /** Vender item vestido na Loja do Ferreiro (tirar antes, [JOGO-23]). A conexão continua. */
  ItemEquipped: "item_equipped",
  /** Vender material ou poção na Loja do Ferreiro: ele não compra ([JOGO-34]). A conexão continua. */
  NotSellable: "not_sellable",
  /** `bag_split` com quantidade fora de 1 a (unidades − 1) ([JOGO-34]). A conexão continua. */
  InvalidAmount: "invalid_amount",
  /** `craft` sem ingredientes para tantas vezes ([JOGO-34]). */
  NotEnoughMaterials: "not_enough_materials",
  /** Poção com a vida/mana já cheia (não gasta, [JOGO-34]). */
  AlreadyFull: "already_full",
  /** `gather_start`: ponto que não existe, longe ou sumido para você (coletou há pouco, [JOGO-34]). */
  GatherUnavailable: "gather_unavailable",
  /** Armazém cheio (comprar outra aba, [JOGO-26]). A conexão continua. */
  StorageFull: "storage_full",
  /** Mercado ([JOGO-25]): o anúncio já vendeu, venceu ou foi tirado. A conexão continua. */
  ListingGone: "listing_gone",
  /** Mercado: comprar o próprio anúncio. */
  OwnListing: "own_listing",
  /** Mercado: já tem 10 anúncios (ativos + vencidos não retirados). */
  TooManyListings: "too_many_listings",
  /** Tickets ([SOC-10]): já tem 3 abertos/em andamento. */
  TooManyTickets: "too_many_tickets",
  /** Tickets: o ticket não existe mais ou já foi fechado. */
  TicketGone: "ticket_gone",
  /** Tickets: título, descrição ou resposta vazios ou longos demais. */
  InvalidTicket: "invalid_ticket",
  /** Tickets: só moderador/admin pode isso. */
  NotStaff: "not_staff",
  /** Mercado: preço fora de 1 a 1 bilhão (inteiro). */
  InvalidPrice: "invalid_price",
  /** Mochila cheia (não dá para tirar o item do slot). A conexão continua. */
  BagFull: "bag_full",
  /** `unequip` de slot vazio. A conexão continua. */
  SlotEmpty: "slot_empty",
  /** Alvo inexistente, morto, você mesmo, ou jogador numa zona sem PvP. A conexão continua. */
  InvalidTarget: "invalid_target",
  /** `cast` de habilidade que não está vestida. A conexão continua. */
  AbilityNotEquipped: "ability_not_equipped",
  /** Habilidade ainda recarregando. A conexão continua. */
  OnCooldown: "on_cooldown",
  /** Mana insuficiente. A conexão continua. */
  NotEnoughMana: "not_enough_mana",
  /** Alvo fora do alcance ao começar. A conexão continua. */
  OutOfRange: "out_of_range",
  /** Habilidade ainda não implementada no servidor (Investida/Disparada até o passo 3c). A conexão continua. */
  AbilityUnavailable: "ability_unavailable",
  /** Não pode agir agora (morto, ou já lançando outra habilidade). A conexão continua. */
  Busy: "busy",
  /** `join` antes de escolher o corpo do personagem. A conexão continua. */
  BodyNotChosen: "body_not_chosen",
  /** `choose_body` numa conta que já escolheu (a escolha é para sempre). A conexão continua. */
  BodyAlreadyChosen: "body_already_chosen",
  /** `inspect` de quem não está (mais) na zona. A conexão continua. */
  PlayerNotFound: "player_not_found",
  /** Ferreiro ([JOGO-16]): moedas a menos que o preço da melhoria. A conexão continua. */
  NotEnoughGold: "not_enough_gold",
  /** Ferreiro: atributo que o conjunto do item não aceita. A conexão continua. */
  InvalidAttribute: "invalid_attribute",
  /** Coliseu ([JOGO-28]): pedido que não vale dentro da arena (inventário, serviços, troca, loja...). */
  InColosseum: "in_colosseum",
  /** Horda ([JOGO-42]): pedido que não vale dentro da partida (loja, troca, mercado, armazém, grupo, abrir a sacola...). */
  InHorde: "in_horde",
  /** Horda: a fila só se entra vivo, no lobby (e o grupo inteiro precisa estar lá). */
  HordeNotInLobby: "horde_not_in_lobby",
  /** Horda: já está numa fila (Coliseu ou Horda), numa janela de aceite ou numa partida. */
  HordeAlreadyQueued: "horde_already_queued",
  /** Horda: conta de convidado não entra. */
  HordeGuest: "horde_guest",
  /** Horda: aceitar/recusar sem partida encontrada, ou votar sem votação aberta. */
  HordeNotPending: "horde_not_pending",
  /** Horda: em grupo, só o líder entra na fila. */
  HordeNotLeader: "horde_not_leader",
  /** Horda: alguém do grupo está com a mochila cheia (precisa de 1 vaga para a Sacola de horda). */
  HordeNoBagSpace: "horde_no_bag_space",
  /** Horda: sacola não encontrada/não é sacola, ou sem espaço na mochila para o que ela dá (nada é gasto). */
  HordeBagFailed: "horde_bag_failed",
  /** Coliseu: a fila só se entra vivo, nas pedras da praça da zona 1. */
  ColosseumNotInSquare: "colosseum_not_in_square",
  /** Coliseu: fila bloqueada por abandono ou recusas seguidas (a mensagem diz quanto falta). */
  ColosseumBanned: "colosseum_banned",
  /** Coliseu: já está numa fila, numa janela de aceite ou numa partida (uma por vez). */
  ColosseumAlreadyQueued: "colosseum_already_queued",
  /** Coliseu: o 1x1 não aceita healer (mão Curandeiro). */
  ColosseumHealerNotAllowed: "colosseum_healer_not_allowed",
  /** Coliseu: conta de convidado não entra. */
  ColosseumGuest: "colosseum_guest",
  /** Coliseu: aceitar/recusar sem partida encontrada. */
  ColosseumNotPending: "colosseum_not_pending",
  /** Coliseu: "Sair da partida" sem estar numa partida. */
  ColosseumNotInPrep: "colosseum_not_in_prep",
  /**
   * Arco/portão ([MUN-07]): bateu em alguém há menos de 10 s (fugir apanhando pode) ou o mapa do outro lado ainda não
   * existe ("Em breve"). O jogador continua na zona. A conexão continua.
   */
  ExitBlocked: "exit_blocked",
  /**
   * "Em combate" ([JOGO-33]): troca de item, troca com jogador, teleporte ou tela de serviço logo depois de dar/levar
   * dano de monstro ou jogador. A conexão continua.
   */
  InCombat: "in_combat",
  /** Capturar a bandeira sem ter guilda ([JOGO-29]). A conexão continua. */
  CastleNoGuild: "castle_no_guild",
  /** Abrir o baú do castelo sem ser da guilda dona. A conexão continua. */
  CastleNotOwner: "castle_not_owner",
  /** Outro motivo de recusa do castelo (sem bandeira, longe, baú vazio, sem castelo aqui). Ver o texto do erro. */
  CastleDenied: "castle_denied",
  /** Já carrega ou já está pegando uma bolsa. A conexão continua. */
  BagBusy: "bag_busy",
  /** Pegar bolsa: nenhuma por perto, longe ou morto. A conexão continua. */
  BagBlocked: "bag_blocked",
  /** Ferreiro/baú: longe dele (ou morto). A conexão continua. */
  TooFar: "too_far",
  /** Baú ([JOGO-19]) que não existe nesta zona. A conexão continua. */
  ChestNotFound: "chest_not_found",
  /** Baú ainda fechado (o acampamento não foi todo morto) ou já fechou. A conexão continua. */
  ChestClosed: "chest_closed",
  /** Item/moedas que não estão (mais) no seu baú. A conexão continua. */
  LootNotFound: "loot_not_found",
  /** Fusão ([JOGO-20]) de dois itens diferentes (só o mesmo item funde). A conexão continua. */
  NotSameItem: "not_same_item",
  /** Fusão: o item a sacrificar está vestido (tire antes). A conexão continua. */
  MaterialEquipped: "material_equipped",
  /** Guilda ([SOC-06]): nome ou tag fora das regras. A conexão continua. */
  InvalidGuild: "invalid_guild",
  /** Guilda: já existe uma guilda com esse nome. A conexão continua. */
  GuildNameTaken: "guild_name_taken",
  /** Guilda: já existe uma guilda com essa tag. A conexão continua. */
  GuildTagTaken: "guild_tag_taken",
  /** Guilda: criar/aceitar convite estando numa guilda, ou convidar quem já tem guilda. A conexão continua. */
  AlreadyInGuild: "already_in_guild",
  /** Guilda: sair/expulsar/convidar sem ter guilda, ou mexer em quem não é da sua. A conexão continua. */
  NotInGuild: "not_in_guild",
  /** Guilda: o cargo não permite (membro convidando, oficial expulsando oficial/líder...). A conexão continua. */
  GuildNoPermission: "guild_no_permission",
  /** Guilda já tem o máximo de membros ({@link GUILD_MAX_MEMBERS}). A conexão continua. */
  GuildFull: "guild_full",
  /** Resposta a um convite de guilda que não existe mais. A conexão continua. */
  GuildInviteNotFound: "guild_invite_not_found",
  /** Saiu de uma guilda há menos de 1 h: ainda não pode entrar em outra. A conexão continua. */
  GuildCooldown: "guild_cooldown",
  /** Grupo ([SOC-03]): convidar/expulsar sem ser o líder. A conexão continua. */
  NotGroupLeader: "not_group_leader",
  /** OBSOLETO (o grupo não tem mais limite desde o protocolo 61); mantido só para o cliente conhecer o código. */
  GroupFull: "group_full",
  /** Convite inválido: você mesmo ou alguém que já está no seu grupo. A conexão continua. */
  InvalidInvite: "invalid_invite",
  /** Resposta a um convite que não existe mais (expirou, quem convidou saiu ou deixou de ser líder). A conexão continua. */
  InviteNotFound: "invite_not_found",
  /** Aceitar um convite estando já num grupo. A conexão continua. */
  AlreadyInGroup: "already_in_group",
  /** Sair/expulsar sem estar num grupo, ou expulsar quem não é do seu grupo. A conexão continua. */
  NotInGroup: "not_in_group",
  /** Amizade ([SOC-04]): pedir a si mesmo ou a quem não aceita pedidos (NPC). A conexão continua. */
  InvalidFriendRequest: "invalid_friend_request",
  /** Pedido de amizade a quem já é seu amigo. A conexão continua. */
  AlreadyFriends: "already_friends",
  /** Pedido de amizade repetido: o anterior ainda espera resposta. A conexão continua. */
  FriendRequestPending: "friend_request_pending",
  /** Resposta a um pedido de amizade que não existe mais (expirou, quem pediu saiu). A conexão continua. */
  FriendRequestNotFound: "friend_request_not_found",
  /** Lista de amigos cheia ({@link MAX_FRIENDS}), a sua ou a do outro. A conexão continua. */
  FriendListFull: "friend_list_full",
  /** Remover quem não é seu amigo. A conexão continua. */
  NotFriends: "not_friends",
  /** Troca ([SOC-05]): pedido inválido (você mesmo, oferta com item que não está na mochila, moedas demais). A conexão continua. */
  InvalidTrade: "invalid_trade",
  /** Troca: os dois não estão a até {@link TRADE_RANGE} m. A conexão continua. */
  TradeTooFar: "trade_too_far",
  /** Troca: você já está numa troca. A conexão continua. */
  TradeBusy: "trade_busy",
  /** Resposta a um pedido de troca que não existe mais. A conexão continua. */
  TradeRequestNotFound: "trade_request_not_found",
  /** Oferta/confirmação/cancelamento sem troca aberta. A conexão continua. */
  NotInTrade: "not_in_trade",
  /** Confirmar antes dos {@link TRADE_CONFIRM_DELAY_SECONDS} s ou com uma mochila sem espaço. A conexão continua. */
  TradeNotReady: "trade_not_ready",
  /** Loja premium ([JOGO-27]): Diamantes a menos que o preço. A conexão continua. */
  NotEnoughDiamonds: "not_enough_diamonds",
  /** Ferreiro: pediu a melhoria garantida sem ter pedra da Loja premium ([JOGO-27]). A conexão continua. */
  NoUpgradeStone: "no_upgrade_stone",
  /** Loja premium: produto de compra única que a conta já tem. A conexão continua. */
  AlreadyOwned: "already_owned",
  /** Loja premium: compra de pacote indisponível (sem compra de teste neste servidor e sem loja do celular ainda). */
  PurchasesUnavailable: "purchases_unavailable",
  /** Loja premium: ainda há uma compra desta conexão em andamento (uma por vez). A conexão continua. */
  PurchasePending: "purchase_pending",
  /** Loja premium: conta de convidado não compra, não troca o nome nem usa cosméticos. A conexão continua. */
  PremiumGuest: "premium_guest",
  /** Guarda-roupa ([JOGO-37]): cosmético que a conta não possui. A conexão continua. */
  CosmeticNotOwned: "cosmetic_not_owned",
  /** Guarda-roupa: cosmético de outro tipo ou de outro conjunto. A conexão continua. */
  CosmeticWrongSet: "cosmetic_wrong_set",
  /** Trocar o nome ([JOGO-38]): nome reservado (outro jogador trocou de nome há menos de 30 dias). A conexão continua. */
  UsernameReserved: "username_reserved",
  /** Trocar o nome: ainda na espera de 30 dias desde a última troca (a mensagem diz a data). A conexão continua. */
  RenameCooldown: "rename_cooldown",
  /** Trocar o nome: bloqueado agora (em troca com jogador, na fila ou partida do Coliseu). A conexão continua. */
  RenameBlocked: "rename_blocked",
  /** Trocar o nome: igual ao nome atual (até nas maiúsculas). A conexão continua. */
  SameUsername: "same_username",
  /** Falha interna (ex.: banco fora do ar). A conexão é fechada. */
  ServerError: "server_error",
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/**
 * Frase por chave dentro de uma mensagem ([INFRA-15], v54): o cliente mostra `key` traduzida com `params`
 * ([CLI-16]); `message` é o mesmo texto em português (cliente velho mostra só ele). Ver `src/i18n/text.ts`.
 * ATENÇÃO: lido em mmo-client/scripts/i18n/server_text.gd.
 */
export interface TextFields {
  /** Chave de `src/i18n/messages.ts` (`srv.*`). */
  readonly key: string;
  /** Valores dos marcadores (texto cru ou número; o nome diz como mostrar, ver `PARAM_NAMES`). */
  readonly params: Readonly<Record<string, string | number>>;
  /** A frase em português já montada. */
  readonly message: string;
}

/**
 * Payload de `error`. ATENÇÃO: contrato ESTÁVEL entre versões (o cliente velho lê `code` e `message` para saber que
 * precisa atualizar, `version_mismatch`): nunca mudar esses dois; `key`/`params` só se somam.
 */
export interface ErrorData extends TextFields {
  readonly code: ErrorCode;
}

/** Close codes do WebSocket usados pelo servidor. */
export const CloseCode = {
  /** Saída normal (inclui logout). */
  Normal: 1000,
  /** Recusado (veja a mensagem `error` enviada antes do fechamento). */
  Rejected: 4000,
  /** Conexão sem resposta ao ping (heartbeat). */
  Timeout: 4001,
  /** A mesma conta entrou por outra conexão (outro aparelho/janela); esta foi derrubada. */
  Replaced: 4002,
  /** Pacote do jogo desatualizado (veja o `update_required` enviado antes): o cliente atualiza e volta sozinho. */
  UpdateRequired: 4003,
} as const;

/**
 * Pacote do jogo que o cliente está rodando (mmo-docs [INFRA-08]), enviado na autenticação (v16).
 * ATENÇÃO: contrato ESTÁVEL entre versões do protocolo (o servidor novo precisa ler o de um cliente velho para mandar
 * ele atualizar): nunca mudar o formato. Montado em mmo-client/scripts/network/network.gd (`_client_build`).
 */
export interface ClientBuild {
  /** Plataforma do pacote (`android`, `desktop`): a mesma pasta de `updates/` e do `publish_update.sh`. */
  readonly platform: string;
  /**
   * Versão do pacote `.pck` em uso (a do manifesto quando foi baixado). `0` = dev (rodando o projeto do código-fonte,
   * sem pacote): nunca é mandado atualizar.
   */
  readonly pack: number;
}

/** Payload de `update_required`. */
export interface UpdateRequiredData {
  /** Versão do pacote publicada agora para a plataforma do cliente. */
  readonly version: number;
}

/** Payload de `register`. Regras em `src/accounts/credentials.ts`. */
export interface RegisterData {
  /** {@link PROTOCOL_VERSION} do cliente. */
  readonly version: number;
  /** Pacote do jogo do cliente (v16). Sem o campo = tratado como dev (nunca mandado atualizar). */
  readonly client?: ClientBuild;
  /** Como o jogador quer aparecer no jogo (é exibido exatamente assim). */
  readonly username: string;
  readonly email: string;
  readonly password: string;
}

/** Payload de `login`. */
export interface LoginData {
  readonly version: number;
  /** Ver {@link RegisterData.client}. */
  readonly client?: ClientBuild;
  /** Username ou e-mail (sem diferenciar maiúsculas). */
  readonly login: string;
  readonly password: string;
}

/** Payload de `password_reset_request` ([INFRA-13]). */
export interface PasswordResetRequestData {
  readonly version: number;
  /** Ver {@link RegisterData.client}. */
  readonly client?: ClientBuild;
  /** Username ou e-mail da conta. */
  readonly login: string;
}

/** Payload de `password_reset_confirm` ([INFRA-13]). */
export interface PasswordResetConfirmData {
  readonly version: number;
  /** Ver {@link RegisterData.client}. */
  readonly client?: ClientBuild;
  /** O mesmo username ou e-mail do pedido. */
  readonly login: string;
  /** Código de 6 dígitos do e-mail. */
  readonly code: string;
  /** Senha nova (regras de `credentials.ts`). */
  readonly password: string;
}

/** Payload de `resume`. */
export interface ResumeData {
  readonly version: number;
  /** Ver {@link RegisterData.client}. */
  readonly client?: ClientBuild;
  /** Token recebido no último `auth_ok`. */
  readonly sessionToken: string;
}

/**
 * Corpos de personagem que existem. ATENÇÃO: espelho em mmo-client/scripts/network/protocol.gd (BODY_*) e nos modelos
 * de mmo-client/scripts/player/character_bodies.gd.
 */
export const BODY_TYPES = ["male", "female"] as const;
export type BodyType = (typeof BODY_TYPES)[number];

/**
 * Corpos de monstro (jogador nenhum escolhe, por isso fora de {@link BODY_TYPES}): `zombie` = o zumbi ([JOGO-13]) e
 * um por mapa da grade ([JOGO-35]): `peasant_zombie` (Campina), `skeleton` (Bosque), `ghost` (Vala), `swamp_zombie`
 * (Charco), `stone_golem` (Ruínas), `gravedigger` (Cemitério), `blood_knight` (Forte), `royal_guard` (Trono).
 * ATENÇÃO: espelho em mmo-client/scripts/network/protocol.gd (BODY_*) e character_bodies.gd.
 */
export const MONSTER_BODY_TYPES = [
  "zombie",
  "peasant_zombie",
  "skeleton",
  "ghost",
  "swamp_zombie",
  "stone_golem",
  "gravedigger",
  "blood_knight",
  "royal_guard",
] as const;
/** Um dos {@link MONSTER_BODY_TYPES}. */
export type MonsterBodyType = (typeof MONSTER_BODY_TYPES)[number];

/** Corpos que um NPC pode ter: os dos jogadores e os de monstro ({@link MONSTER_BODY_TYPES}). */
export const NPC_BODY_TYPES = [...BODY_TYPES, ...MONSTER_BODY_TYPES] as const;
export type NpcBodyType = (typeof NPC_BODY_TYPES)[number];

/** Payload de `choose_body`. */
export interface ChooseBodyData {
  readonly body: BodyType;
  /**
   * Arma escolhida na mesma tela (v42): uma das `STARTER_WEAPONS` do catálogo; chega vestida. `null` = sem arma
   * (só testes e `--dev-user` sem `--weapon=`; o cliente de verdade sempre manda).
   */
  readonly weapon: string | null;
}

/** Payload de `join`. */
export interface JoinData {
  /** Id da zona (ex.: `"zone_1"`). */
  readonly zone: string;
}

/** Maior número de sequência aceito (cabe com folga num int de 32 bits). */
export const MAX_INPUT_SEQ = 2_000_000_000;

/** Payload de `input`: direção desejada no mundo para um tick. */
export interface InputData {
  /** Número do input, crescente a partir de 1. O servidor devolve o último processado em `snapshot.ack`. */
  readonly seq: number;
  /** Direção no plano XZ do mundo; comprimento até 1 (maior é normalizado pelo servidor). */
  readonly x: number;
  readonly z: number;
}

/** Slots vestidos (mesma ordem da HUD). ATENÇÃO: igual a EQUIP_SLOTS em src/items/catalog.ts. */
export const EQUIP_SLOT_NAMES = ["hand", "head", "chest", "feet"] as const;
export type EquipSlotName = (typeof EQUIP_SLOT_NAMES)[number];

/**
 * Aparência: o `itemId` vestido em cada slot (`null` = vazio). Vai no `PlayerInfo` e no evento `look`, para todos
 * verem o equipamento de todos ([ART-02]). ATENÇÃO: lido por mmo-client/scripts/network/player_state.gd.
 */
export type Look = Readonly<Record<EquipSlotName, string | null>>;

/**
 * Nível de melhoria de cada peça vestida ([JOGO-16]), para todos verem o brilho da peça ([JOGO-17]). Só os slots
 * com nível > 0. ATENÇÃO: lido por mmo-client/scripts/network/player_state.gd (`look_levels`).
 */
export type LookLevels = Readonly<Partial<Record<EquipSlotName, number>>>;

/** Payload de `equip`. */
export interface EquipData {
  /** `uid` do item na mochila. */
  readonly uid: string;
}

/** Payload de `unequip`. */
export interface UnequipData {
  readonly slot: EquipSlotName;
  /** Vaga da mochila onde o item foi solto (arrastar, [CLI-10]); `null`/ausente = no fim. */
  readonly index: number | null;
}

/** Payload de `upgrade`: o item (vestido ou na mochila) e o atributo escolhido ([JOGO-16]). */
/** Uma peça vestida na hora da morte (o que a roleta mostra). */
export interface DeathItemView {
  readonly slot: EquipSlotName;
  readonly item: ItemView;
}

/**
 * Payload de `death_report` ([JOGO-21]): quem matou, moedas e XP perdidas, as peças vestidas (a roleta), qual foi
 * sorteada (`null` = nada vestido) e se quebrou (sumiu), e em quantos segundos renasce sozinho.
 * ATENÇÃO: lido em mmo-client/scripts/network/network.gd (DeathReport).
 */
export interface DeathReportData {
  /** Nome de quem matou (jogador: o nome dele; NPC: o nome em português, reserva). */
  readonly killer: string;
  /** Tipo do NPC que matou (`npc.<killerKind>.name`, v54); "" = foi um jogador (mostrar `killer`). */
  readonly killerKind: string;
  readonly goldLost: number;
  readonly xpLost: number;
  /** Níveis perdidos (morte para jogador, [JOGO-22]). */
  readonly levelsLost: number;
  readonly equipped: readonly DeathItemView[];
  readonly pickedSlot: EquipSlotName | null;
  readonly broken: boolean;
  /** `true` = uma proteção da roleta da Loja premium ([JOGO-27]) foi gasta: a peça sorteada não quebrou. */
  readonly protected: boolean;
  readonly autoRespawnSeconds: number;
}

/** Payload de `fuse` ([JOGO-20]): o item que sobe e o item igual que é sacrificado (da mochila). */
export interface FuseData {
  readonly targetUid: string;
  /** Os itens sacrificados (1 a {@link MAX_FUSE_BATCH}); tudo ou nada. Clientes antigos mandam só `materialUid`. */
  readonly materialUids: readonly string[];
}

/** Payload de `fuse_result`: o item que subiu, quantos níveis ganhou, experiência recebida e onde ficou. */
export interface FuseResultData {
  readonly uid: string;
  readonly levelsGained: number;
  readonly xpGained: number;
  readonly level: number;
  readonly xp: number;
  readonly xpNext: number;
}

/** Payload de `chest_open` ([JOGO-19]). */
export interface ChestRequestData {
  readonly chestId: string;
}

/** Payload de `chest_take`: o baú e o `lootId` do que pegar. */
export interface ChestTakeData {
  readonly chestId: string;
  readonly lootId: string;
}

/**
 * Baú de acampamento como vai no `welcome` ([JOGO-19]): onde fica (no chão, m), nível, se o acampamento tem chefe e se
 * está aberto agora. Depois muda pelo evento `chest`. ATENÇÃO: lido em mmo-client/scripts/network/network.gd.
 */
export interface ChestView {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly level: number;
  readonly boss: boolean;
  readonly open: boolean;
  /**
   * Segundos até o acampamento voltar inteiro ([JOGO-19]; 0 = nenhum relógio): baú aberto, ou acampamento pela metade
   * parado sem combate. O cliente conta sozinho e mostra no mapa ([CLI-11]); o evento `chest` atualiza.
   */
  readonly resetIn: number;
}

/** Uma coisa do seu baú: item (com a ficha completa, nível e atributos) ou moedas. */
export type LootView =
  | { readonly lootId: string; readonly kind: "item"; readonly item: ItemView }
  | { readonly lootId: string; readonly kind: "gold"; readonly amount: number };

/** Payload de `chest_loot`: o que sobrou para quem pediu (vazio = nada para você neste baú). */
export interface ChestLootData {
  readonly chestId: string;
  readonly entries: readonly LootView[];
}

export interface UpgradeData {
  readonly uid: string;
  readonly attribute: AttributeId;
  /**
   * Rubi posto no encaixe da pedra ([JOGO-27], [JOGO-39]): `itemId` de `ruby_red`/`ruby_blue`/`ruby_yellow`/`ruby_white`;
   * soma o bônus dele à chance de dar certo. O servidor gasta 1 rubi da mochila (sempre, dando certo ou não) só se a
   * chance sem ele for menor que 100%; sem o rubi, a melhoria é recusada. `null` (ausente) = sem pedra.
   */
  readonly stone: string | null;
}

/**
 * Payload de `tutorial_ack` ([JOGO-40]): o passo que o cliente diz ter concluído.
 * ATENÇÃO: espelho em mmo-client/scripts/network/protocol.gd.
 */
export interface TutorialAckData {
  /** Número do passo ({@link TutorialStep}). */
  readonly step: number;
}

/**
 * Payload de `tutorial` ([JOGO-40]): em que passo a conta está. `Done` (9) = sem tutorial (o cliente esconde tudo).
 * ATENÇÃO: espelho em mmo-client/scripts/network/protocol.gd e scripts/ui/tutorial_state.gd.
 */
export interface TutorialData {
  /** Número do passo ({@link TutorialStep}). */
  readonly step: number;
  /** `true` = o passo acabou de mudar (o cliente toca o aviso e mostra o texto novo); `false` = retomada ao entrar na zona. */
  readonly fresh: boolean;
}

/** Payload de `upgrade_result` ([JOGO-16]). */
export interface UpgradeResultData {
  readonly uid: string;
  /** `true` = subiu de nível; `false` = falhou (perdeu só as moedas). */
  readonly success: boolean;
  /** Moedas pagas. */
  readonly cost: number;
  readonly attribute: AttributeId;
  /** Nível do item depois da tentativa. */
  readonly level: number;
  /** Pontos que o atributo ganhou (0 se falhou; 1 = novo; 2 = reforço). */
  readonly points: number;
}

/** Payload de `market_list` ([JOGO-25]): busca (nome do item ou do conjunto), slot opcional, ordem e página (0…). */
export interface MarketListData {
  readonly query: string;
  readonly slot: EquipSlotName | null;
  readonly sort: "price" | "new";
  readonly page: number;
}

/** Payload de `market_sell`: o item da mochila e o preço (moedas). */
export interface MarketSellData {
  readonly uid: string;
  readonly price: number;
}

/** Payload de `market_buy` / `market_cancel`. */
export interface MarketListingRef {
  readonly listingId: string;
}

/** Um anúncio visto pelo cliente. ATENÇÃO: lido em mmo-client/scripts/ui/market_panel.gd (MarketListing). */
export interface MarketListingView {
  readonly id: string;
  readonly item: ItemView;
  readonly price: number;
  /** Taxa paga ao anunciar (volta ao cancelar/retirar). */
  readonly fee: number;
  readonly sellerName: string;
  readonly status: "active" | "expired" | "sold";
  /** Segundos até vencer (0 se vencido/vendido). */
  readonly expiresIn: number;
  /** Quem comprou (só nos seus vendidos), ou `null`. */
  readonly buyerName: string | null;
}

/** Payload de `market_page`. */
export interface MarketPageData {
  readonly listings: readonly MarketListingView[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

/** Payload de `market_mine_list`. */
export interface MarketMineData {
  readonly listings: readonly MarketListingView[];
  /** Máximo de anúncios abertos por jogador (10). */
  readonly maxListings: number;
}

/** Payload de `market_result`: o que foi feito, o item, o preço e as moedas que mudaram (taxa paga/devolvida, preço). */
export interface MarketResultData extends MarketItemRef {
  readonly action: "sell" | "buy" | "cancel";
  readonly price: number;
  readonly gold: number;
}

/** Payload de `market_sold`: um item seu vendeu. */
export interface MarketSoldData extends MarketItemRef {
  readonly price: number;
  /** Quem comprou; "" = não se sabe (o cliente mostra "alguém" no idioma dele, v54). */
  readonly buyerName: string;
}

/** O item de um aviso do Mercado (v54: o cliente traduz o nome pelo `itemId`). */
export interface MarketItemRef {
  readonly itemId: string;
  /** Quantos (pilha de poções/materiais; 1 nos outros). */
  readonly count: number;
  /** Nome em português ("Poção de vida x20"), reserva. */
  readonly itemName: string;
}

/** Payload de `ticket_create` ([SOC-10]). Os textos são limpos e medidos no servidor (`cleanTicketText`). */
export interface TicketCreateData {
  readonly kind: TicketKind;
  readonly title: string;
  readonly text: string;
  /** Aparelho (modelo, versão do Android), só informativo; "" = não disse. */
  readonly device: string;
}

/** Payload de `ticket_progress`. */
export interface TicketRefData {
  readonly ticketId: string;
}

/** Payload de `ticket_close`: a resposta final. */
export interface TicketCloseData {
  readonly ticketId: string;
  readonly reply: string;
}

/**
 * Um ticket visto pelo cliente. Os campos de equipe (`playerName`, `device`, `platform`, `pack`, `zone`, `x`, `z`) só vêm
 * em `ticket_staff_list`; para o dono do ticket vêm vazios/0. ATENÇÃO: lido em mmo-client/scripts/network/ticket_info.gd.
 */
export interface TicketView {
  readonly id: string;
  readonly kind: TicketKind;
  readonly status: TicketStatus;
  readonly title: string;
  readonly text: string;
  /** Quando abriu e quando fechou (ms, `Date.now()` do servidor; 0 = não fechou). */
  readonly createdAt: number;
  readonly closedAt: number;
  /** Resposta final e quem respondeu ("" enquanto não fechou). */
  readonly reply: string;
  readonly staffName: string;
  readonly playerName: string;
  /** Nomes antigos de quem abriu ([JOGO-38]); só para a equipe (vazio para o jogador). */
  readonly previousNames: readonly string[];
  readonly device: string;
  readonly platform: string;
  readonly pack: number;
  readonly zone: string;
  readonly x: number;
  readonly z: number;
}

/** Payload de `ticket_list`: os meus e quantos ocupam vaga (de `maxOpen`). */
export interface TicketListData {
  readonly tickets: readonly TicketView[];
  readonly open: number;
  readonly maxOpen: number;
}

/** Payload de `ticket_staff_list`. */
export interface TicketStaffListData {
  readonly tickets: readonly TicketView[];
}

/** Payload de `ticket_result`: o que foi feito e o título do ticket. */
export interface TicketResultData {
  readonly action: "create" | "progress" | "close";
  readonly title: string;
}

/** Payload de `ticket_answered`: a equipe respondeu e fechou um ticket seu. */
export interface TicketAnsweredData {
  readonly ticketId: string;
  readonly title: string;
}

/** Payload de `chat_send` ([SOC-09]). `to` = nome do jogador (só no privado). */
export interface ChatSendData {
  readonly channel: ChatChannel;
  readonly text: string;
  readonly to: string | null;
}

/** Payload de `admin_hint` (cliente → servidor): o texto do campo do chat ([JOGO-43]). */
export interface AdminHintRequestData {
  readonly text: string;
}

/** Payload de `chat`. ATENÇÃO: lido em mmo-client/scripts/network/network.gd (chat_received). */
export interface ChatData {
  readonly channel: ChatChannel;
  readonly fromId: string;
  /** Nome de quem falou, como foi cadastrado. */
  readonly from: string;
  readonly level: number;
  /** Tag da guilda de quem falou ([SOC-06]), ou `null`. */
  readonly guildTag: string | null;
  readonly text: string;
  /** Privado: nome de quem recebe (a cópia de quem mandou mostra "para X"). Outros canais: `null`. */
  readonly to: string | null;
}

/** Motivo de `chat_refused`. */
export type ChatRefusedReason = "spam" | "repeat" | "cooldown" | "invalid" | "not_in_group" | "not_in_guild" | "player_not_found";

/** Payload de `chat_refused`: o motivo e, quando é espera, quantos segundos faltam. */
export interface ChatRefusedData {
  readonly channel: ChatChannel;
  readonly reason: ChatRefusedReason;
  readonly seconds: number;
}

/** Payload de `shop_buy` ([JOGO-23]): a peça do catálogo a comprar (+0). */
export interface ShopBuyData {
  readonly itemId: string;
}

/** Payload de `shop_sell` ([JOGO-23]): o item da mochila a vender. */
export interface ShopSellData {
  readonly uid: string;
}

/** Uma peça à venda: a ficha (+0) e o preço em moedas. */
export interface ShopOfferView {
  readonly item: ItemView;
  readonly price: number;
}

/** Payload de `shop`. ATENÇÃO: lido em mmo-client/scripts/network/network.gd (shop_received). */
export interface ShopData {
  readonly offers: readonly ShopOfferView[];
}

/** Payload de `shop_result`: o que foi comprado/vendido e por quanto (moedas). */
export interface ShopResultData {
  readonly action: "buy" | "sell";
  readonly itemId: string;
  readonly gold: number;
}

/** Preço vindo da rede (`expectedPrice`): inteiro, 0 ou mais. */
function isPrice(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** Id de produto/pacote da Loja premium vindo da rede: texto curto (o catálogo confere se existe). */
function isPremiumId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64;
}

/** Payload de `premium_buy` ([JOGO-27]): o produto a comprar com Diamantes e o preço que o cliente mostrou. */
export interface PremiumBuyData {
  readonly productId: string;
  /** Preço (Diamantes) mostrado na tela; diferente do atual → `premium_price_changed`, nada cobrado. */
  readonly expectedPrice: number;
}

/** Payload de `premium_rename` ([JOGO-38]): o nome novo e o preço que o cliente mostrou. */
export interface PremiumRenameData {
  readonly username: string;
  readonly expectedPrice: number;
}

/** Payload de `wardrobe_set` ([JOGO-37]). */
export interface WardrobeSetData {
  /** `set` (skin de conjunto), `weapon` (skin de arma), `aura` ou `trail`. */
  readonly kind: "set" | "weapon" | "aura" | "trail";
  /** Conjunto (`ItemDef.set`, ex.: "Cavaleiro") nas skins; `null` em aura/rastro. */
  readonly set: string | null;
  /** Cosmético escolhido; `null` = "Padrão" (skins) / "Nenhum" (aura/rastro). */
  readonly cosmeticId: string | null;
}

/** Payload de `premium_price_changed`: o preço atual do produto. */
export interface PremiumPriceChangedData {
  readonly productId: string;
  readonly price: number;
}

/** Payload de `rename_result` ([JOGO-38]). */
export interface RenameResultData {
  /** O nome novo (também o login). */
  readonly username: string;
  /** Segundos até poder trocar de novo (30 dias). */
  readonly nextRenameIn: number;
}

/**
 * Visual cosmético que todos veem ([JOGO-37]), já com a regra do conjunto completo: só os ativos. Ausente = nenhum.
 * ATENÇÃO: lido por mmo-client/scripts/network/player_state.gd (`cosmetics`).
 */
export interface CosmeticsView {
  readonly set?: string;
  readonly weapon?: string;
  readonly aura?: string;
  readonly trail?: string;
}

/** Payload de `premium_pack`: o pacote de Diamantes a comprar. */
export interface PremiumPackData {
  readonly packId: string;
}

/** Um produto na Loja premium. */
export interface PremiumProductView {
  readonly id: string;
  /** Aba: `visual`, `vip`, `convenience` ou `power`. */
  readonly category: string;
  readonly name: string;
  readonly description: string;
  /** Preço agora em Diamantes (com o desconto da Vitrine, se houver). É o que vai em `expectedPrice`. */
  readonly price: number;
  /** Preço cheio (sem desconto). */
  readonly basePrice: number;
  /** Desconto agora, em % (0 = sem desconto). */
  readonly discount: number;
  /** `true` = só dá para comprar uma vez. */
  readonly once: boolean;
  /** `true` = compra única que a conta já tem (selo "Adquirido"). */
  readonly owned: boolean;
  /** Cosmético que o produto dá ([JOGO-37]); ausente nos outros. */
  readonly cosmetic?: { readonly id: string; readonly kind: string; readonly set: string | null };
}

/** Uma oferta da Vitrine ([JOGO-27]). */
export interface ShowcaseOfferView {
  readonly productId: string;
  /** Preço com desconto, em Diamantes. */
  readonly price: number;
  readonly basePrice: number;
  /** Desconto, em %. */
  readonly discount: number;
  /** Segundos até a oferta acabar. */
  readonly endsIn: number;
}

/** Guarda-roupa da própria conta ([JOGO-37]): conjunto → cosmético escolhido; aura/rastro ou `null`. Só para o dono. */
export interface WardrobeView {
  readonly sets: Readonly<Record<string, string>>;
  readonly weapons: Readonly<Record<string, string>>;
  readonly aura: string | null;
  readonly trail: string | null;
}

/** Situação da troca de nome ([JOGO-38]) da própria conta. */
export interface RenameStatusView {
  /** Preço agora (com desconto da Vitrine, se houver). */
  readonly price: number;
  /** Segundos até poder trocar (0 = já pode). Voltar a um nome reservado próprio não espera. */
  readonly availableIn: number;
  /** Nomes antigos ainda reservados para a conta (dá para voltar sem espera) e quantos segundos faltam. */
  readonly reserved: readonly { readonly username: string; readonly expiresIn: number }[];
}

/** Um pacote de Diamantes. */
export interface PremiumPackView {
  readonly id: string;
  readonly diamonds: number;
  /**
   * Preço em centavos por moeda (`BRL`, `USD`), só para mostrar; o cliente escolhe a moeda pela região do aparelho
   * ([CLI-16]). ATENÇÃO: lido em mmo-client/scripts/network/premium_state.gd.
   */
  readonly prices: Readonly<Record<"BRL" | "USD", number>>;
  /** `true` = nunca comprou este pacote: a 1ª compra vem em dobro. */
  readonly doubled: boolean;
}

/**
 * Payload de `premium`: o que a conta tem e o que a Loja vende. Tempos em segundos que FALTAM (o relógio do aparelho
 * não importa); 0 = inativo. ATENÇÃO: lido em mmo-client/scripts/network/network.gd (premium_received).
 */
export interface PremiumData {
  readonly diamonds: number;
  readonly vipSeconds: number;
  readonly xpBoostSeconds: number;
  readonly upgradeStones: number;
  readonly deathProtections: number;
  /** Vagas de anúncio a mais no Mercado agora (permanentes + VIP). */
  readonly marketSlots: number;
  readonly products: readonly PremiumProductView[];
  readonly packs: readonly PremiumPackView[];
  /** `true` = este servidor aceita a compra de teste dos pacotes (dev, sem dinheiro). */
  readonly testPurchases: boolean;
  /** Vitrine: banner semanal (`null` sem produto) e as ofertas do dia. */
  readonly showcase: { readonly banner: ShowcaseOfferView | null; readonly daily: readonly ShowcaseOfferView[] };
  /** Cosméticos que a conta possui (ids). Só para o dono. */
  readonly cosmetics: readonly string[];
  readonly wardrobe: WardrobeView;
  /** Espaços a mais na mochila (0 ou 10). */
  readonly bagSlots: number;
  readonly rename: RenameStatusView;
  /** `true` = conta de convidado: a Loja pede para criar conta. */
  readonly guest: boolean;
}

/** Payload de `premium_result`: o que foi comprado e quantos Diamantes entraram (pacote) ou saíram (produto). */
export interface PremiumResultData {
  /** `rename` = trocou o nome ([JOGO-38]). */
  readonly kind: "pack" | "product" | "rename";
  readonly id: string;
  /** Nome do produto, ou "N Diamantes" no pacote. */
  readonly name: string;
  readonly diamonds: number;
}

/** Uma linha do histórico de compras. */
export interface PremiumHistoryEntryView {
  /** Quando (ms desde 1970, UTC). */
  readonly at: number;
  readonly kind: "pack" | "product";
  /** Id do produto ou do pacote (o cliente traduz o nome por ele, v54). */
  readonly id: string;
  /** Nome do produto ou "N Diamantes" (português; reserva). */
  readonly name: string;
  /** Diamantes que entraram (+) ou saíram (−). */
  readonly diamonds: number;
  readonly test: boolean;
}

/** Payload de `premium_history_list`: da mais nova para a mais velha. */
export interface PremiumHistoryData {
  readonly entries: readonly PremiumHistoryEntryView[];
}

/** Payload de `item_destroy`: o item (vestido ou na mochila) a destruir ([JOGO-24]). */
export interface ItemDestroyData {
  readonly uid: string;
}

/** Payload de `gather_start` ([JOGO-34]): o ponto de coleta (id do `welcome`). */
export interface GatherStartData {
  readonly nodeId: string;
}

/** Payload de `craft` ([JOGO-34]): a receita (id de `recipes` do `welcome`) e quantas vezes (1 a 999). */
export interface CraftData {
  readonly recipe: string;
  readonly times: number;
}

/** Payload de `consumable_set` ([JOGO-34]): a carta (0 ou 1) e a poção (`itemId`), ou `null` para esvaziar. */
export interface ConsumableSetData {
  readonly card: number;
  readonly itemId: string | null;
}

/** Payload de `consumable_use` ([JOGO-34]): a carta (0 ou 1). */
export interface ConsumableUseData {
  readonly card: number;
}

/** Um ponto de coleta no chão ([JOGO-34]): o item que dá e onde fica (m). Id novo a cada lugar novo. */
export interface GatherNodeView {
  readonly id: string;
  readonly itemId: string;
  readonly x: number;
  readonly z: number;
}

/** Payload de `gather_nodes` ([JOGO-34]): todos os pontos de coleta no chão da zona agora. */
export interface GatherNodesData {
  readonly nodes: readonly GatherNodeView[];
}

/**
 * Payload de `gather` ([JOGO-34]): `started` (barrinha de `seconds` s), `done` (o ponto some para todos e volta em outro
 * lugar em `respawnIn` s; o `inventory` novo vem junto), `full` (mochila cheia, o ponto continua) ou `cancelled` (dano,
 * andou, lançou, morreu, ou outro jogador coletou antes).
 */
export interface GatherData {
  readonly nodeId: string;
  readonly state: "started" | "done" | "full" | "cancelled";
  readonly seconds: number;
  readonly itemId?: string;
  readonly respawnIn?: number;
}

/** Ingrediente de uma receita no `welcome`. */
export interface IngredientView {
  readonly itemId: string;
  readonly name: string;
  readonly amount: number;
}

/**
 * Receita no `welcome` ([JOGO-34]): estação (`furnace` = aba do Ferreiro, `alchemy` = Bancada), ingredientes por vez
 * e o que sai. ATENÇÃO: lida em mmo-client/scripts/ui/craft_view.gd.
 */
export interface RecipeView {
  readonly id: string;
  readonly station: "furnace" | "alchemy";
  readonly ingredients: readonly IngredientView[];
  readonly output: string;
  readonly outputName: string;
  readonly amount: number;
}

/** Payload de `craft_result` ([JOGO-34]): quanto saiu de qual item. */
export interface CraftResultData {
  readonly recipe: string;
  readonly itemId: string;
  readonly itemName: string;
  readonly made: number;
}

/** Payload de `consumable_used` ([JOGO-34]): a carta, a poção e a recarga (s) do tipo dela (vida ou mana). */
export interface ConsumableUsedData {
  readonly card: number;
  readonly itemId: string;
  readonly resource: "hp" | "mana";
  readonly cooldown: number;
}

/** Carta de consumível no `inventory` ([JOGO-34]): a poção e quantas há somando a mochila (0 = acabou). */
export interface ConsumableCardView {
  readonly itemId: string;
  readonly name: string;
  readonly count: number;
}

/** Payload de `bag_split` ([JOGO-34]): a pilha da mochila e quantas unidades vão para a vaga nova. */
export interface BagSplitData {
  readonly uid: string;
  readonly amount: number;
}

/** Payload de `bag_move`: **vagas** da grade da mochila (0 = primeira; podem ter buracos, `ItemView.pos`). */
export interface BagMoveData {
  readonly from: number;
  readonly to: number;
}

/** Payload de `cast`. O que vai depende do tipo de mira da habilidade ([JOGO-06]). */
export interface CastData {
  readonly abilityId: string;
  /** Mira "target": id do alvo. */
  readonly targetId: string | null;
  /**
   * Mira "direction": direção no plano XZ (não precisa estar normalizada).
   * Mira "area": ponto no chão (limitado ao alcance pelo servidor). Outras miras: ignorado.
   */
  readonly x: number | null;
  readonly z: number | null;
  /**
   * Habilidades de movimento (Investida, Disparada): número na MESMA sequência dos `input` ([JOGO-07]).
   * O servidor processa o comando na fila, na ordem em que o cliente previu. `null` nas outras.
   */
  readonly seq: number | null;
}

/** Payload de `inspect`. */
export interface InspectData {
  /** Id do jogador cujos atributos se quer ver (pode ser você mesmo). */
  readonly playerId: string;
}

/** Payload de `group_invite` e `group_kick`: o jogador convidado/expulso. */
export interface GroupTargetData {
  readonly playerId: string;
}

/** Payload de `group_answer`. */
export interface GroupAnswerData {
  /** Quem convidou (o `fromId` do {@link GroupInvitedData}). */
  readonly fromId: string;
  /** `true` = aceitar, `false` = recusar. */
  readonly accept: boolean;
}

/** Payload de `friend_request` e `friend_remove`: o outro jogador. */
export interface FriendTargetData {
  readonly playerId: string;
}

/** Payload de `friend_answer`. */
export interface FriendAnswerData {
  /** Quem pediu (o `fromId` do {@link FriendRequestedData}). */
  readonly fromId: string;
  /** `true` = aceitar, `false` = recusar. */
  readonly accept: boolean;
}

/**
 * Opção da Configuração social: `always` = mostra os pedidos/convites; `hide` = recusa sozinho, sem mostrar nada (quem
 * pediu vê "X recusou"). ATENÇÃO: mmo-client/scripts/network/protocol.gd (SOCIAL_*).
 */
export const SOCIAL_VISIBILITIES = ["always", "hide"] as const;
export type SocialVisibility = (typeof SOCIAL_VISIBILITIES)[number];

/**
 * Quem vê o seu perfil (tela de Atributos, [SOC-08]): todos, só os amigos ou ninguém (você mesmo sempre vê).
 * ATENÇÃO: mmo-client/scripts/network/protocol.gd (PROFILE_*).
 */
export const PROFILE_VISIBILITIES = ["public", "friends", "nobody"] as const;
export type ProfileVisibility = (typeof PROFILE_VISIBILITIES)[number];

/** Configuração social da conta (mmo-docs [SOC-04], [INFRA-07]). Vai no `auth_ok` e no `social_settings`. */
export interface SocialSettings {
  /** "Solicitações de amizade: Sempre / Ocultar". */
  readonly friendRequests: SocialVisibility;
  /** "Convites de grupo: Sempre / Ocultar" ([SOC-03]). */
  readonly groupInvites: SocialVisibility;
  /** "Convites de guilda: Sempre / Ocultar" ([SOC-06]). */
  readonly guildInvites: SocialVisibility;
  /** "Perfil: Público / Só amigos / Ninguém" ([SOC-08]). */
  readonly profile: ProfileVisibility;
  /** "Pedidos de troca: Sempre / Ocultar" ([SOC-05]). */
  readonly tradeRequests: SocialVisibility;
}

/** Configuração de conta nova (e de conta antiga, sem o campo): mostra tudo. */
export const DEFAULT_SOCIAL_SETTINGS: SocialSettings = {
  friendRequests: "always",
  groupInvites: "always",
  guildInvites: "always",
  profile: "public",
  tradeRequests: "always",
};

/** Mensagem cliente → servidor já validada (formato; as regras de conta são checadas depois). */
export type ClientMessage =
  | { readonly type: typeof ClientMessageType.Register; readonly data: RegisterData }
  | { readonly type: typeof ClientMessageType.Login; readonly data: LoginData }
  | { readonly type: typeof ClientMessageType.Resume; readonly data: ResumeData }
  | { readonly type: typeof ClientMessageType.Logout; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.PasswordResetRequest; readonly data: PasswordResetRequestData }
  | { readonly type: typeof ClientMessageType.PasswordResetConfirm; readonly data: PasswordResetConfirmData }
  | { readonly type: typeof ClientMessageType.KeepAlive; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.ChooseBody; readonly data: ChooseBodyData }
  | { readonly type: typeof ClientMessageType.Join; readonly data: JoinData }
  | { readonly type: typeof ClientMessageType.Input; readonly data: InputData }
  | { readonly type: typeof ClientMessageType.Equip; readonly data: EquipData }
  | { readonly type: typeof ClientMessageType.Unequip; readonly data: UnequipData }
  | { readonly type: typeof ClientMessageType.BagMove; readonly data: BagMoveData }
  | { readonly type: typeof ClientMessageType.BagSort; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.BagSplit; readonly data: BagSplitData }
  | { readonly type: typeof ClientMessageType.ItemDestroy; readonly data: ItemDestroyData }
  | { readonly type: typeof ClientMessageType.GatherStart; readonly data: GatherStartData }
  | { readonly type: typeof ClientMessageType.Craft; readonly data: CraftData }
  | { readonly type: typeof ClientMessageType.ConsumableSet; readonly data: ConsumableSetData }
  | { readonly type: typeof ClientMessageType.ConsumableUse; readonly data: ConsumableUseData }
  | { readonly type: typeof ClientMessageType.ShopOpen; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.PremiumOpen; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.PremiumBuy; readonly data: PremiumBuyData }
  | { readonly type: typeof ClientMessageType.PremiumPack; readonly data: PremiumPackData }
  | { readonly type: typeof ClientMessageType.PremiumHistory; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.WardrobeSet; readonly data: WardrobeSetData }
  | { readonly type: typeof ClientMessageType.PremiumRename; readonly data: PremiumRenameData }
  | { readonly type: typeof ClientMessageType.HordeOpen; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.HordeQueue; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.HordeLeave; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.HordeAccept; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.HordeDecline; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.HordeReady; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.HordeVote; readonly data: HordeVoteData }
  | { readonly type: typeof ClientMessageType.HordeBagOpen; readonly data: ItemDestroyData }
  | { readonly type: typeof ClientMessageType.ColosseumOpen; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.ColosseumQueue; readonly data: ColosseumQueueData }
  | { readonly type: typeof ClientMessageType.ColosseumLeave; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.ColosseumAccept; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.ColosseumDecline; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.ColosseumReady; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.ColosseumLeaveMatch; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.ShopBuy; readonly data: ShopBuyData }
  | { readonly type: typeof ClientMessageType.ShopSell; readonly data: ShopSellData }
  | { readonly type: typeof ClientMessageType.StoragePut; readonly data: ItemDestroyData }
  | { readonly type: typeof ClientMessageType.StorageTake; readonly data: ItemDestroyData }
  | { readonly type: typeof ClientMessageType.StorageBuyTab; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.ChatSend; readonly data: ChatSendData }
  | { readonly type: typeof ClientMessageType.AdminHint; readonly data: AdminHintRequestData }
  | { readonly type: typeof ClientMessageType.MarketList; readonly data: MarketListData }
  | { readonly type: typeof ClientMessageType.MarketMine; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.MarketSell; readonly data: MarketSellData }
  | { readonly type: typeof ClientMessageType.MarketBuy; readonly data: MarketListingRef }
  | { readonly type: typeof ClientMessageType.MarketCancel; readonly data: MarketListingRef }
  | { readonly type: typeof ClientMessageType.TicketCreate; readonly data: TicketCreateData }
  | { readonly type: typeof ClientMessageType.TicketList; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.TicketStaffList; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.TicketProgress; readonly data: TicketRefData }
  | { readonly type: typeof ClientMessageType.TicketClose; readonly data: TicketCloseData }
  | { readonly type: typeof ClientMessageType.Upgrade; readonly data: UpgradeData }
  | { readonly type: typeof ClientMessageType.TutorialAck; readonly data: TutorialAckData }
  | { readonly type: typeof ClientMessageType.ChestOpen; readonly data: ChestRequestData }
  | { readonly type: typeof ClientMessageType.Fuse; readonly data: FuseData }
  | { readonly type: typeof ClientMessageType.Respawn; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.Recall; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.CastleCapture; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.CastleCaptureCancel; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.CastleTakeBag; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.BagPickup; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.BagPickupCancel; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.ChestTake; readonly data: ChestTakeData }
  | { readonly type: typeof ClientMessageType.ChestTakeAll; readonly data: ChestRequestData }
  | { readonly type: typeof ClientMessageType.Cast; readonly data: CastData }
  | { readonly type: typeof ClientMessageType.Inspect; readonly data: InspectData }
  | { readonly type: typeof ClientMessageType.GroupInvite; readonly data: GroupTargetData }
  | { readonly type: typeof ClientMessageType.GroupAnswer; readonly data: GroupAnswerData }
  | { readonly type: typeof ClientMessageType.GroupKick; readonly data: GroupTargetData }
  | { readonly type: typeof ClientMessageType.GroupLeave; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.FriendRequest; readonly data: FriendTargetData }
  | { readonly type: typeof ClientMessageType.FriendAnswer; readonly data: FriendAnswerData }
  | { readonly type: typeof ClientMessageType.FriendRemove; readonly data: FriendTargetData }
  | { readonly type: typeof ClientMessageType.SocialSettings; readonly data: SocialSettings }
  | { readonly type: typeof ClientMessageType.GuildCreate; readonly data: GuildCreateData }
  | { readonly type: typeof ClientMessageType.GuildInvite; readonly data: GuildTargetData }
  | { readonly type: typeof ClientMessageType.GuildAnswer; readonly data: GuildAnswerData }
  | { readonly type: typeof ClientMessageType.GuildLeave; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.GuildKick; readonly data: GuildTargetData }
  | { readonly type: typeof ClientMessageType.GuildRole; readonly data: GuildRoleData }
  | { readonly type: typeof ClientMessageType.RankingRequest; readonly data: RankingRequestData }
  | { readonly type: typeof ClientMessageType.TradeRequest; readonly data: TradeTargetData }
  | { readonly type: typeof ClientMessageType.TradeAnswer; readonly data: TradeAnswerData }
  | { readonly type: typeof ClientMessageType.TradeOffer; readonly data: TradeOfferData }
  | { readonly type: typeof ClientMessageType.TradeConfirm; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.TradeCancel; readonly data: Record<string, never> }
  | { readonly type: typeof ClientMessageType.GuildList; readonly data: GuildListRequestData }
  | { readonly type: typeof ClientMessageType.GuildInfo; readonly data: GuildIdData }
  | { readonly type: typeof ClientMessageType.GuildRequest; readonly data: GuildIdData }
  | { readonly type: typeof ClientMessageType.GuildRequestAnswer; readonly data: GuildRequestAnswerData }
  | { readonly type: typeof ClientMessageType.GuildDescription; readonly data: GuildDescriptionData };

/** Estado público de um jogador, como vai no `snapshot` (a cada tick, sem o nome para economizar). */
export interface PlayerSnapshot {
  /** Id do jogador (playerId). */
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotY: number;
  /** Vida atual e máxima (arredondada a 0,1). */
  readonly hp: number;
  readonly maxHp: number;
  /**
   * Nível ([JOGO-12]): jogadores (o da conta) e NPCs. Público — os outros veem o nível, mas a XP só vai no `me`.
   * ATENÇÃO: lido em mmo-client/scripts/network/player_state.gd (apply_snapshot).
   */
  readonly level: number;
  /** Morto (esperando renascer). */
  readonly dead: boolean;
  /** Escudo ativo (dano que ainda absorve; 0 = sem escudo). */
  readonly shield: number;
  /** Redução de dano ativa (0..1; 0 = nenhuma), [JOGO-09]. O cliente mostra um brilho dourado. */
  readonly guard: number;
  /** Disparada ativa (multiplicador de velocidade; 1 = normal). */
  readonly speed: number;
  /**
   * Mana atual e máxima (arredondada a 0,1). Só jogadores (bonecos/NPCs não têm): o cliente mostra a barra de
   * mana embaixo da de vida, acima da cabeça ([CLI-04]). Campo opcional: cliente antigo ignora.
   */
  readonly mana?: number;
  readonly maxMana?: number;
}

/**
 * Boneco de treino / NPC: mesmos campos do jogador + nome. Vai em `welcome.npcs` e `snapshot.npcs`.
 * Campos opcionais dos NPCs de teste ([JOGO-11]); cliente antigo ignora.
 * ATENÇÃO: lidos em mmo-client/scripts/network/player_state.gd (from_snapshot) e scripts/world/zone.gd.
 */
export interface NpcSnapshot extends PlayerSnapshot {
  /** Nome em português (reserva; o cliente mostra `npc.<kind>.name`, v54). */
  readonly name: string;
  /** Tipo do NPC para traduzir o nome (`dummy`, `blacksmith`, `campina_melee`, `campina_boss`…, [CLI-16]). */
  readonly kind: string;
  /** Corpo: desenhar um personagem com esse corpo (em vez do boneco de palha), vestindo `look`. Pode ser de monstro. */
  readonly body?: NpcBodyType;
  readonly look?: Look;
  /** Aliado: jogadores podem curar/proteger (saco de pancadas). */
  readonly ally?: boolean;
  /** `false`: não serve de alvo de ataque dos jogadores (atirador invulnerável, aliado). Sem campo = serve. */
  readonly targetable?: boolean;
  /** Monstro (zumbi, [JOGO-13]): o cliente mostra só vida, nível e barra de lançamento, sem nome. */
  readonly monster?: boolean;
  /**
   * Tamanho do corpo (vezes o normal; ausente = 1): o chefe é um zumbi maior ([JOGO-18]). O cliente escala o modelo e
   * sobe as barras. ATENÇÃO: PlayerState.scale em mmo-client/scripts/network/player_state.gd.
   */
  readonly scale?: number;
  /** Chefe ([JOGO-18]): o cliente mostra o nome em dourado acima dele e o mapa marca diferente. Ausente = não é. */
  readonly boss?: boolean;
  /**
   * Serviço do NPC: `"blacksmith"` = ferreiro (tela de melhoria, [JOGO-16]); `"storage"` = baú do Armazém
   * ([JOGO-26]); `"market"` = tenda do Mercador ([JOGO-25]); `"colosseum"` = estande do Coliseu ([MUN-06], [JOGO-28]);
   * `"alchemy"` = bancada de alquimia (receitas de poção, [JOGO-34]); `"premium"` = Loja premium ([JOGO-27]).
   * Ausente = nenhum. ATENÇÃO: lido em mmo-client (hud/zone).
   */
  readonly service?: "blacksmith" | "storage" | "market" | "colosseum" | "alchemy" | "premium";
}

/** Evento de combate do tick (para números de dano e efeitos). Vai em `snapshot.events` para todos da zona. */
export type CombatEvent =
  | {
      readonly type: "damage";
      readonly source: string;
      readonly target: string;
      /** Dano na vida. */
      readonly amount: number;
      /** Dano absorvido pelo escudo (0 sem escudo). */
      readonly absorbed: number;
      readonly ability: string;
      /** Golpe crítico (atributo Crítico, [JOGO-16]): o cliente mostra o número maior. Ausente = normal. */
      readonly crit?: true;
    }
  | {
      readonly type: "cast_start";
      readonly source: string;
      readonly ability: string;
      /** Alvo (mira "target"/"ally"); "" nas outras miras (inclusive o ataque simples, que é por direção). */
      readonly target: string;
      readonly duration: number;
      /** Ponto mirado (área) ou um ponto na direção (linha); para efeitos visuais. Ausente nas outras miras. */
      readonly x?: number;
      readonly z?: number;
      /** Raio da área (ou meia-largura da linha), em m: o cliente desenha o aviso no chão para todos. */
      readonly radius?: number;
      /** Tipo de mira da habilidade: "direction" = aviso em faixa (ou leque, com `arc`), "area" = círculo. */
      readonly aim?: string;
      /**
       * Golpe em leque ([JOGO-05]): abertura total em radianos, centrada na direção de (x, z); `radius` = alcance do
       * leque (m). O cliente desenha o aviso em leque (monstros) ou o clarão do golpe (ataque simples). Ausente = linha.
       */
      readonly arc?: number;
      /**
       * Segundos antes do fim em que o tiro sai da mão (ataque do cajado, Raio; [JOGO-08]): o cliente lança o
       * projétil visual nesse instante; depois dele andar não cancela. Ausente = sem soltura antecipada.
       */
      readonly release?: number;
      /**
       * Golpe do ataque simples que já saiu ([JOGO-05]): o efeito foi na hora e `duration` é o tempo de execução. O
       * cliente anima e mostra o clarão/projétil, sem aviso no chão nem barra de carregamento. Ausente nos outros.
       */
      readonly instant?: true;
    }
  | {
      /** Projétil saiu ([JOGO-08]): voa em linha reta de (x, z) na direção (dirX, dirZ) a `speed` m/s até `range` m. */
      readonly type: "projectile";
      readonly id: number;
      readonly source: string;
      readonly ability: string;
      readonly x: number;
      readonly z: number;
      readonly dirX: number;
      readonly dirZ: number;
      readonly speed: number;
      readonly range: number;
      readonly radius: number;
    }
  /** Projétil `id` acabou em (x, z): acertou alguém (vem junto um `damage`) ou chegou ao alcance (vem um `miss`). */
  | { readonly type: "projectile_end"; readonly id: number; readonly x: number; readonly z: number }
  | { readonly type: "heal"; readonly source: string; readonly target: string; readonly amount: number; readonly ability: string }
  | { readonly type: "impact"; readonly source: string; readonly ability: string; readonly x: number; readonly z: number; readonly radius: number }
  | { readonly type: "miss"; readonly source: string; readonly target: string; readonly ability: string }
  /**
   * Lançamento de `source` cancelado porque ele andou ([JOGO-05]/[JOGO-06]): sem efeito. Habilidade: mana devolvida
   * e recarga zerada. Golpe do ataque simples: sem dano; recomeça quando ele parar no alcance. O cliente para a
   * animação/aviso no chão e libera a carta/o botão Atacar.
   */
  | { readonly type: "cast_cancel"; readonly source: string; readonly ability: string }
  | { readonly type: "death"; readonly id: string; readonly killer: string }
  | { readonly type: "respawn"; readonly id: string }
  /** O monstro `id` notou alguém e vai atacar em instantes ([JOGO-32]): o cliente mostra "!" em cima dele. */
  | { readonly type: "monster_alert"; readonly id: string }
  /** `source` começou o ritual de voltar ao lobby (tecla B, [MUN-08]): brilho azul por `duration` s. */
  | { readonly type: "recall_start"; readonly source: string; readonly duration: number }
  /** O ritual de `source` foi cancelado (andou, atacou, entrou em combate ou morreu): some o brilho. */
  | { readonly type: "recall_cancel"; readonly source: string }
  /** O chefe `id` ficou com raiva (abaixo da metade da vida, [JOGO-32]): mais rápido e com a habilidade mais cedo. */
  | { readonly type: "monster_enrage"; readonly id: string }
  /** O jogador `id` subiu para o nível `level` ([JOGO-12]): vida/mana máximas novas já vêm no snapshot. */
  | { readonly type: "level_up"; readonly id: string; readonly level: number }
  /** O jogador `id` trocou o que veste (aparência nova). */
  | { readonly type: "look"; readonly id: string; readonly look: Look; readonly levels?: LookLevels; readonly cosmetics?: CosmeticsView }
  /**
   * Baú de acampamento abriu (acampamento morto) ou fechou (reset), ou o relógio da volta começou/mudou/parou
   * (`resetIn` como em {@link ChestView}), [JOGO-19]. Vai para todos da zona.
   */
  | { readonly type: "chest"; readonly id: string; readonly open: boolean; readonly x: number; readonly z: number; readonly resetIn: number };

/** Só de quem recebe o snapshot (os outros não sabem). */
export interface OwnStatus {
  readonly mana: number;
  readonly maxMana: number;
  /** Segundos até renascer (0 = vivo). */
  readonly respawnIn: number;
  /** Lançamento em andamento (`null` = nenhum): habilidade, alvo e segundos que faltam. */
  readonly casting: { readonly ability: string; readonly target: string; readonly remaining: number } | null;
  /**
   * Nível do personagem, XP juntada dentro dele e XP que o nível pede para subir (nunca 0: o jogo não tem nível máximo), [JOGO-12].
   * O cliente desenha a linha de XP embaixo da vida/mana e o quadrado do nível ([CLI-08]); não calcula nada.
   * ATENÇÃO: lido em mmo-client/scripts/network/network.gd (snapshot → me) e scripts/world/zone.gd.
   */
  readonly level: number;
  readonly xp: number;
  readonly xpNext: number;
  /** Moedas do personagem ([JOGO-15]); o cliente mostra no Inventário. ATENÇÃO: lido em network.gd (`me.gold`). */
  readonly gold: number;
  /**
   * "Em combate" ([JOGO-33]): segundos que faltam (arredondados para cima; 0 = fora de combate). O cliente mostra o
   * aviso e não abre as telas bloqueadas; quem recusa é o servidor. ATENÇÃO: lido em network.gd (`me.combat`).
   */
  readonly combat: number;
  /**
   * Efeitos temporários do próprio jogador, na ordem em que chegaram (2026-12-13, [CLI-08]): um por escudo acumulado
   * (`kind: "shield"`, cada um com o seu tempo) e a redução de dano (`"guard"`). `ability` = id da habilidade (o cliente
   * usa o ícone dela); `seconds` = segundos que faltam, arredondados para cima. Vazio = nada ativo. O "Em combate" vem
   * em `combat`. ATENÇÃO: lido em mmo-client/scripts/network/network.gd (`me.effects`).
   */
  readonly effects: readonly ActiveEffect[];
}

/** Um efeito temporário ativo no `me.effects` ([CLI-08]). ATENÇÃO: lido em mmo-client/scripts/network/network.gd. */
export interface ActiveEffect {
  readonly kind: "shield" | "guard";
  /** Id da habilidade que deu o efeito (ícone no cliente). */
  readonly ability: string;
  /** Segundos que faltam (inteiro, para cima). */
  readonly seconds: number;
}

/** Jogador completo, como vai no `welcome` e no `player_joined`: posição + nome exibido + aparência. */
export interface PlayerInfo extends PlayerSnapshot {
  /** Username exatamente como foi cadastrado. */
  readonly name: string;
  /** O que está vestindo (muda depois pelo evento `look`). */
  readonly look: Look;
  /** Nível de melhoria das peças vestidas (brilho, [JOGO-17]); ausente = nenhuma melhorada. */
  readonly levels?: LookLevels;
  /** Visual cosmético ([JOGO-37]: skin de conjunto/arma, aura, rastro); ausente = nenhum. Muda pelo evento `look`. */
  readonly cosmetics?: CosmeticsView;
  /** Corpo do personagem (qual modelo desenhar). */
  readonly body: BodyType;
  /** Guilda ([SOC-06]): id (cor de guildeiro) e tag (`[TAG][nível] nome`). Ausentes = sem guilda. Muda por `player_guild`. */
  readonly guildId?: string;
  readonly guildTag?: string;
}

/** Parâmetros da simulação enviados no `welcome`. */
export interface SimParams {
  /** Ticks por segundo. */
  readonly tickRate: number;
  /** Velocidade de caminhada, m/s. */
  readonly moveSpeed: number;
  /** Metade do lado da zona, em metros. */
  readonly zoneHalfSize: number;
  /** Muro redondo da zona (raio em m, centro na origem; o lobby, [MUN-06]): o cliente prende a predição nele. 0 = nenhum. */
  readonly wallRadius: number;
  /**
   * Paredes e torres dos acampamentos do mapa ([JOGO-18]): o cliente prende a predição nelas ({@link constrainWalls}).
   * Ausente = zona sem paredes (lobby, arena). ATENÇÃO: espelho em mmo-client/scripts/network/network.gd.
   */
  readonly walls?: CampWalls;
}

/** Habilidade como o cliente vê: nome, mira e os números para exibir (quem aplica é o servidor). Metros, segundos. */
export interface AbilityView {
  readonly id: string;
  readonly title: string;
  /** Frase curta para a ficha do item no inventário. */
  readonly description: string;
  /** "target" | "direction" | "area" | "area_self" | "self" | "ally" ([JOGO-09]). */
  readonly aim: string;
  readonly range: number;
  readonly radius: number;
  /** Tempo de recarga em segundos (o cliente mostra o "relógio" na carta; o servidor é quem recusa antes da hora). */
  readonly cooldown: number;
  /** Tempo de lançamento em segundos (o personagem fica virado para o alvo/direção durante ele). */
  readonly castTime: number;
  /** Mana gasta (o cliente confere antes de prever Investida/Disparada). */
  readonly manaCost: number;
  /** Investida: metros percorridos e em quantos segundos (passos = round(s × tick)); Disparada: multiplicador,
   * segundos e passos. 0 nas outras. */
  readonly dashDistance: number;
  readonly dashSeconds: number;
  readonly speedMultiplier: number;
  readonly speedSeconds: number;
  /**
   * Só para MOSTRAR na ficha do item (quem aplica é o servidor): dano por alvo, cura, escudo (absorve) e por quantos
   * segundos, velocidade do projétil (m/s; 0 = acerta na hora). 0 = não tem.
   */
  readonly damage: number;
  readonly heal: number;
  readonly shield: number;
  readonly shieldSeconds: number;
  readonly projectileSpeed: number;
  /** Golpe em leque: abertura total em radianos (0 = linha). Prévia da mira do ⚔ ([JOGO-05]). */
  readonly arc: number;
  /** Golpe em leque: máximo de alvos (0 = todos). Só exibição. */
  readonly maxTargets: number;
  /** Redução de dano (0..1) e por quantos segundos ([JOGO-09]). 0 = não tem. */
  readonly damageReduction: number;
  readonly reductionSeconds: number;
  /** Provocar (Desafio, [JOGO-14]): por quantos segundos os monstros em volta ficam presos em quem lançou. 0 = não tem (v18). */
  readonly tauntSeconds: number;
}

/** Perfil do conjunto: cada atributo em "zero" | "low" | "medium" | "high" ([JOGO-09]). Só exibição. */
export interface SetProfileView {
  readonly damage: string;
  readonly health: string;
  readonly healing: string;
  readonly cooldown: string;
}

/** Tipo de item no {@link ItemView} ([JOGO-34]); "bag" = Sacola de horda (plan-6). */
export type ItemKind = "equipment" | "material" | "potion" | "bag";

/** Item como o cliente vê. */
export interface ItemView {
  /**
   * Vaga na grade da mochila (0 = primeira): só nos itens de `inventory.bag`. ATENÇÃO: lido em inventory_state.gd.
   * Ausente = fora da mochila (vestido, baú, armazém).
   */
  readonly pos?: number;
  readonly uid: string;
  readonly itemId: string;
  readonly name: string;
  /** Frase curta e conjunto ("Mago", "Cavaleiro", "Atirador") para a ficha do item. */
  readonly description: string;
  readonly set: string;
  /** Slot onde se veste; `null` em material e poção (não se vestem, [JOGO-34]). */
  readonly slot: EquipSlotName | null;
  /**
   * "equipment" (peça do catálogo), "material", "potion" ou "bag" (empilháveis, [JOGO-34], plan-6). ATENÇÃO: lido em
   * mmo-client/scripts/items/inventory_state.gd.
   */
  readonly kind: ItemKind;
  /** Unidades na vaga (peça = 1) e o máximo de uma pilha (peça = 1; empilhável = 99). */
  readonly count: number;
  readonly maxStack: number;
  /** Vida máxima extra enquanto vestido ([JOGO-09]). */
  readonly bonusHp: number;
  /** Perfil do conjunto do item em baixo/médio/alto (`null` se o conjunto não tem perfil). */
  readonly profile: SetProfileView | null;
  /** Ataque simples (só armas). */
  readonly basicAttack: AbilityView | null;
  readonly abilities: readonly AbilityView[];
  /** Nível de melhoria ([JOGO-16]): 0 = +0; sem teto. */
  readonly level: number;
  /**
   * Raridade ([JOGO-31]): "common" | "uncommon" | "rare" | "epic" | "legendary". ATENÇÃO: espelhada em
   * `mmo-client/scripts/items/item_rarity.gd` e lida em `inventory_state.gd`.
   */
  readonly rarity: Rarity;
  /** Pontos de cada atributo ganhos no ferreiro (só os que têm pontos). */
  readonly attrs: Readonly<Partial<Record<AttributeId, number>>>;
  /** Atributos que o ferreiro aceita para este item (do conjunto), na ordem da tela. */
  readonly upgradeAttributes: readonly AttributeId[];
  /** Preço (moedas) e chance (0 a 1) da próxima melhoria. O cliente não calcula. */
  readonly upgradeCost: number;
  readonly upgradeChance: number;
  /**
   * Fusão ([JOGO-20]): experiência juntada rumo ao próximo nível, quanto o próximo nível pede e quanto este item vale
   * se for fundido em outro igual. ATENÇÃO: lido em mmo-client/scripts/items/inventory_state.gd.
   */
  readonly xp: number;
  readonly xpNext: number;
  readonly fusionXp: number;
  /** Quanto a Loja do Ferreiro paga por este item ([JOGO-23], `sellPrice`). ATENÇÃO: lido em inventory_state.gd. */
  readonly sellPrice: number;
}

/** Payload de `inventory`. */
export interface InventoryView {
  readonly equipped: Readonly<Record<EquipSlotName, ItemView | null>>;
  readonly bag: readonly ItemView[];
  readonly bagCapacity: number;
  /** Ataque simples quando não há arma na mão. */
  readonly unarmedAttack: AbilityView;
  /** Itens no Armazém ([JOGO-26]). ATENÇÃO: lidos em mmo-client/scripts/items/inventory_state.gd. */
  readonly storage: readonly ItemView[];
  /** Espaços do Armazém (20 por aba). */
  readonly storageCapacity: number;
  /** Preço (moedas) da próxima aba do Armazém. */
  readonly storageTabCost: number;
  /**
   * As 2 cartas de consumível da HUD ([JOGO-34]); `null` = vazia. ATENÇÃO: lidas em
   * mmo-client/scripts/items/inventory_state.gd.
   */
  readonly consumables: readonly (ConsumableCardView | null)[];
}

/** Item vestido como aparece nos Atributos de um jogador: só o que se mostra (sem uid nem habilidades). */
export interface EquippedItemSummary {
  readonly itemId: string;
  readonly name: string;
  /** Conjunto ("Mago", "Cavaleiro"...): cor da moldura do ícone no cliente. */
  readonly set: string;
}

/**
 * Força do jogador pelo nível ([JOGO-12]): multiplicadores (1 = nível 0) do dano, da cura e do escudo que ele dá.
 * Hoje os três são iguais (1 + 1% por nível); separados para poderem divergir sem mudar o protocolo.
 */
export interface PowerView {
  readonly damage: number;
  readonly healing: number;
  readonly shield: number;
}

/**
 * Payload de `attributes` (resposta ao `inspect`, mmo-docs [SOC-02]): o que a tela de Atributos mostra.
 * ATENÇÃO: lido em mmo-client/scripts/ui/attributes_panel.gd (AttributesPanel.show_attributes).
 */
export interface AttributesView {
  /** Id do jogador. */
  readonly id: string;
  readonly name: string;
  readonly level: number;
  /** Vida e mana máximas (com a vida extra dos itens e o nível; 1 casa decimal). */
  readonly maxHp: number;
  readonly maxMana: number;
  readonly power: PowerView;
  /** O que veste em cada slot (`null` = vazio). */
  readonly equipped: Readonly<Record<EquipSlotName, EquippedItemSummary | null>>;
  /** Contadores do perfil ([SOC-08]). */
  readonly stats: StatsView;
}

/** Contadores do perfil na tela de Atributos ([SOC-08]); começaram do zero em 2026-11-17. */
export interface StatsView {
  /** XP ganha matando monstros (vida inteira, 1 casa). */
  readonly monsterXp: number;
  /** Jogadores mortos (PvP). */
  readonly kills: number;
  /** Mortes (para monstro e jogador). */
  readonly deaths: number;
}

/**
 * `attributes` de um perfil fechado para quem pediu (Configuração → Perfil: Só amigos / Ninguém, [SOC-08]): só quem é,
 * nada dos atributos. O cliente mostra "Perfil privado".
 */
export interface HiddenAttributesView {
  readonly id: string;
  readonly name: string;
  readonly level: number;
  readonly hidden: true;
}

/** Payload de `attributes`: o perfil inteiro, ou fechado ({@link HiddenAttributesView}). */
export type AttributesData = AttributesView | HiddenAttributesView;

/** Segundos que um convite de grupo espera resposta; depois expira (quem convidou recebe o aviso `expired`). */
export const GROUP_INVITE_SECONDS = 30;

/** Um membro do grupo como vai na mensagem `group`. */
export interface GroupMemberView {
  readonly id: string;
  readonly name: string;
  readonly level: number;
}

/**
 * Grupo de quem recebe ([SOC-03]): o líder e os membros na ordem em que entraram (o líder é o primeiro; se ele sai,
 * o seguinte vira líder). ATENÇÃO: lido em mmo-client/scripts/network/group_state.gd (GroupState.from_dict).
 */
export interface GroupView {
  readonly leaderId: string;
  readonly members: readonly GroupMemberView[];
}

/** Payload de `group`: o seu grupo, ou `null` = sem grupo. */
export interface GroupData {
  readonly group: GroupView | null;
}

/** Payload de `group_invited`. */
export interface GroupInvitedData {
  /** Quem convidou (responder com `group_answer { fromId }`). */
  readonly fromId: string;
  readonly fromName: string;
  /** Segundos até o convite expirar ({@link GROUP_INVITE_SECONDS}). */
  readonly expiresIn: number;
}

/**
 * Tipos de aviso de grupo (`group_notice.code`): `accepted`/`rejected`/`expired`/`in_group` = resposta ao SEU convite
 * (o convidado aceitou, recusou, não respondeu a tempo, já tem grupo); `joined` = alguém entrou (ou você entrou);
 * `left` = alguém saiu; `kicked` = alguém foi expulso (ou você); `leader` = líder novo; `disbanded` = o grupo acabou.
 */
export type GroupNoticeCode = "accepted" | "rejected" | "expired" | "in_group" | "joined" | "left" | "kicked" | "leader" | "disbanded";

/** Payload de `group_notice`: o aviso por chave ({@link TextFields}) e de quem se trata. */
export interface GroupNoticeData extends TextFields {
  readonly code: GroupNoticeCode;
  /** Nome do jogador de quem o aviso fala (pode ser você). */
  readonly name: string;
}

/** Moedas para criar uma guilda ([SOC-06]; manter não custa nada). ATENÇÃO: espelho em mmo-client/scripts/network/protocol.gd (GUILD_CREATE_COST). */
export const GUILD_CREATE_COST = 1000;
/** Máximo de membros de uma guilda ([SOC-06]). */
export const GUILD_MAX_MEMBERS = 50;
/** Segundos que um convite de guilda espera resposta (como o de grupo). */
export const GUILD_INVITE_SECONDS = 30;
/** Segundos sem poder aceitar convite de guilda depois de sair por vontade própria (1 h; expulso não pega). */
export const GUILD_LEAVE_COOLDOWN_SECONDS = 3600;

/** Cargo na guilda: líder (um só), oficial ou membro. ATENÇÃO: mmo-client/scripts/network/guild_state.gd (ROLE_*). */
export type GuildRole = "leader" | "officer" | "member";

/** Payload de `guild_create`. */
export interface GuildCreateData {
  /** Nome da guilda (3 a 20: letras, números e espaços; único). */
  readonly name: string;
  /** Tag de 3 letras/números (única; guardada em maiúsculas). */
  readonly tag: string;
  /** Descrição breve (até {@link GUILD_DESCRIPTION_MAX} caracteres; pode ser vazia). */
  readonly description: string;
}

/** Tamanho máximo da descrição da guilda (caracteres). ATENÇÃO: mmo-client/scripts/network/guild_state.gd. */
export const GUILD_DESCRIPTION_MAX = 120;
/** Dias que um pedido para entrar espera resposta. */
export const GUILD_REQUEST_DAYS = 7;
/** Máximo de guildas no Procurar guilda. */
export const GUILD_LIST_MAX = 50;

/** Payload de `guild_list`: o texto da busca (vazio = lista normal). */
export interface GuildListRequestData {
  readonly query: string;
}

/** Payload de `guild_info` e `guild_request`: a guilda. */
export interface GuildIdData {
  readonly guildId: string;
}

/** Payload de `guild_request_answer`. */
export interface GuildRequestAnswerData {
  /** Quem pediu para entrar. */
  readonly playerId: string;
  readonly accept: boolean;
}

/** Payload de `guild_description`. */
export interface GuildDescriptionData {
  readonly description: string;
}

/** Um pedido para entrar, como líder/oficial vê. */
export interface GuildRequestView {
  readonly id: string;
  readonly name: string;
  /** Quando pediu (ms desde 1970). */
  readonly at: number;
}

/** Uma guilda na lista do Procurar guilda. */
export interface GuildSummaryView {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
  readonly members: number;
}

/** Payload de `guild_list` (resposta). */
export interface GuildListData {
  /** O texto buscado (igual ao do pedido; vazio = lista normal). */
  readonly query: string;
  readonly guilds: readonly GuildSummaryView[];
}

/** Payload de `guild_info`: a ficha da guilda. */
export interface GuildInfoView {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
  readonly description: string;
  readonly leaderName: string;
  readonly members: number;
  /** Quando foi criada (ms desde 1970). */
  readonly createdAt: number;
  /** Soma da XP de monstros e dos jogadores mortos dos membros (global, do ranking, [SOC-07]). */
  readonly monsterXp: number;
  readonly kills: number;
  /** `true` = você já pediu para entrar (esperando resposta). */
  readonly requested: boolean;
}

/** Payload de `guild_invite` e `guild_kick`: o outro jogador. */
export interface GuildTargetData {
  readonly playerId: string;
}

/** Payload de `guild_answer`. */
export interface GuildAnswerData {
  /** Quem convidou (o `fromId` do {@link GuildInvitedData}). */
  readonly fromId: string;
  readonly accept: boolean;
}

/** Payload de `guild_role`: o novo cargo de um membro (o líder não muda por aqui). */
export interface GuildRoleData {
  readonly playerId: string;
  readonly role: "officer" | "member";
}

/** Um membro na lista da guilda. */
export interface GuildMemberView {
  readonly id: string;
  readonly name: string;
  readonly role: GuildRole;
  readonly online: boolean;
  /** Nível de quem está online numa zona; `null` = offline/desconhecido. */
  readonly level: number | null;
}

/** A guilda como o cliente vê (Menu → Guilda). */
export interface GuildView {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
  readonly description: string;
  /** Pedidos para entrar (só para líder e oficiais; os outros recebem lista vazia). */
  readonly requests: readonly GuildRequestView[];
  /** Membros: líder, oficiais e membros, cada grupo do mais antigo ao mais novo. */
  readonly members: readonly GuildMemberView[];
}

/** Payload de `guild`. */
export interface GuildData {
  readonly guild: GuildView | null;
}

/** Payload de `guild_invited`. */
export interface GuildInvitedData {
  readonly fromId: string;
  readonly fromName: string;
  readonly guildName: string;
  readonly guildTag: string;
  /** Segundos até o convite expirar ({@link GUILD_INVITE_SECONDS}). */
  readonly expiresIn: number;
}

/**
 * Tipos de aviso de guilda (`guild_notice.code`): `accepted`/`rejected`/`expired` = resposta ao SEU convite;
 * `joined`/`left`/`kicked` = alguém entrou/saiu/foi expulso (ou você); `leader` = líder novo; `role` = cargo mudou;
 * `created` = você criou a guilda; `disbanded` = a guilda acabou (saiu o último); `request` = alguém pediu para entrar
 * (líder/oficiais); `request_sent` = seu pedido foi enviado; `description` = a descrição mudou.
 */
export type GuildNoticeCode =
  | "accepted"
  | "rejected"
  | "expired"
  | "joined"
  | "left"
  | "kicked"
  | "leader"
  | "role"
  | "created"
  | "disbanded"
  | "request"
  | "request_sent"
  | "description";

/** Payload de `guild_notice`: o aviso por chave ({@link TextFields}). */
export interface GuildNoticeData extends TextFields {
  readonly code: GuildNoticeCode;
}

/** Distância máxima (m) entre os dois para pedir, aceitar e manter uma troca ([SOC-05]). ATENÇÃO: = TRADE_RANGE em mmo-client/scripts/network/protocol.gd. */
export const TRADE_RANGE = 10;
/** Segundos que um pedido de troca espera resposta (como o convite de grupo). */
export const TRADE_REQUEST_SECONDS = 30;
/** Segundos depois da última mudança (de qualquer oferta) até "Confirmar" valer ([SOC-05]). */
export const TRADE_CONFIRM_DELAY_SECONDS = 2;
/** Segundos da contagem (5, 4, 3, 2, 1) depois que os dois confirmaram, até a troca acontecer. */
export const TRADE_COUNTDOWN_SECONDS = 5;
/** Máximo de itens numa oferta (o tamanho da mochila). */
export const TRADE_MAX_ITEMS = 30;

/** Payload de `trade_request`: com quem trocar. */
export interface TradeTargetData {
  readonly playerId: string;
}

/** Payload de `trade_answer`. */
export interface TradeAnswerData {
  /** Quem pediu (o `fromId` do {@link TradeRequestedData}). */
  readonly fromId: string;
  readonly accept: boolean;
}

/** Payload de `trade_offer`: a oferta inteira (substitui a anterior). */
export interface TradeOfferData {
  /** `uid` dos itens da MOCHILA oferecidos (vestido não entra), sem repetir; até {@link TRADE_MAX_ITEMS}. */
  readonly uids: readonly string[];
  /** Moedas oferecidas (inteiro ≥ 0, até o que você tem). */
  readonly gold: number;
}

/** Payload de `trade_requested`. */
export interface TradeRequestedData {
  readonly fromId: string;
  readonly fromName: string;
  /** Segundos até expirar ({@link TRADE_REQUEST_SECONDS}). */
  readonly expiresIn: number;
}

/** Uma oferta como aparece na janela: os itens (ficha completa, para a ficha do item) e as moedas. */
export interface TradeOfferView {
  readonly items: readonly ItemView[];
  readonly gold: number;
}

/**
 * Payload de `trade_state`: a troca do ponto de vista de quem recebe. ATENÇÃO: lido em
 * mmo-client/scripts/network/trade_state.gd (TradeState.from_dict).
 */
export interface TradeStateData {
  readonly partnerId: string;
  readonly partnerName: string;
  /** O que VOCÊ oferece / o que o outro oferece. */
  readonly mine: TradeOfferView;
  readonly theirs: TradeOfferView;
  readonly myConfirmed: boolean;
  readonly theirConfirmed: boolean;
  /** Segundos até "Confirmar" valer (0 = já vale; o cliente conta sozinho a partir daqui). */
  readonly confirmIn: number;
  /** Segundos que faltam na contagem final (os dois confirmaram), ou `null` sem contagem. */
  readonly countdown: number | null;
  /** Por que não dá para confirmar agora (`srv.trade.bag_full`, por chave, v54), ou `null`. */
  readonly problem: TextFields | null;
}

/** Payload de `trade_done`. */
export interface TradeDoneData {
  readonly partnerName: string;
}

/**
 * Tipos de aviso de troca (`trade_notice.code`): `rejected`/`expired`/`busy` = resposta ao SEU pedido (recusou, não
 * respondeu, já está trocando); `cancelled` = alguém fechou a janela; `too_far` = passaram de {@link TRADE_RANGE} m;
 * `damaged` = alguém levou dano; `left` = alguém saiu da zona; `failed` = no fim algo não batia mais (item sumiu, moedas).
 */
export type TradeNoticeCode = "rejected" | "expired" | "busy" | "cancelled" | "too_far" | "damaged" | "left" | "failed";

/** Payload de `trade_notice`: o aviso por chave ({@link TextFields}). */
export interface TradeNoticeData extends TextFields {
  readonly code: TradeNoticeCode;
  /** Nome do outro jogador. */
  readonly name: string;
}

// --- Horda ([JOGO-42]). ATENÇÃO: espelho em mmo-client/scripts/network/protocol.gd e mmo-client/scripts/horde/horde_data.gd. ---

/** Payload de `npc_sync`: NPCs novos (como no `welcome.npcs`) e ids dos que saíram da zona. ATENÇÃO: lido em mmo-client/scripts/network/network.gd. */
export interface NpcSyncData {
  readonly add: readonly NpcSnapshot[];
  readonly remove: readonly string[];
}

/** Voto da votação da Horda. */
export type HordeVoteChoice = "stay" | "leave";

/** Payload de `horde_vote`: ficar (vermelho) ou sair (verde). */
export interface HordeVoteData {
  readonly choice: HordeVoteChoice;
}

/** Payload de `horde_info` (tela da Horda). */
export interface HordeInfoData {
  /** Você está numa fila ou numa janela de aceite. */
  readonly queued: boolean;
  /** Quantas entradas (solo ou grupo) esperam vaga na fila. */
  readonly waiting: number;
}

/** Payload de `horde_found`: segundos para aceitar e quantos jogadores precisam aceitar. */
export interface HordeFoundData {
  readonly seconds: number;
  readonly total: number;
}

/** Payload de `horde_accept_status`. */
export interface HordeAcceptStatusData {
  readonly accepted: number;
  readonly total: number;
}

/**
 * Payload de `horde_cancelled`: `you_refused` = você recusou ou deixou passar; `other_refused` = outro do grupo recusou/não
 * respondeu; `left` = alguém saiu do lobby ou da fila. Sem punição.
 */
export interface HordeCancelledData {
  readonly reason: "you_refused" | "other_refused" | "left";
}

/** Fase da partida da Horda. ATENÇÃO: mesmas strings de mmo-client/scripts/horde/horde_data.gd. */
export type HordePhaseName = "loading" | "countdown" | "wave" | "vote" | "over";

/** Um jogador da partida da Horda no `horde_state`. */
export interface HordeMemberView {
  readonly id: string;
  readonly name: string;
  /** Morto (assiste até a contagem seguinte). */
  readonly dead: boolean;
  /** Sem conexão (o corpo continua na arena). */
  readonly offline: boolean;
  /** Já votou (só vale na votação). */
  readonly voted: boolean;
}

/** Payload de `horde_state`. */
export interface HordeStateData {
  readonly phase: HordePhaseName;
  /** Horda em jogo (na contagem, a que vai começar): também o nível dos monstros. */
  readonly wave: number;
  /** Segundos até a fase acabar (contagem e votação); 0 na horda. */
  readonly secondsLeft: number;
  readonly monstersAlive: number;
  readonly monstersTotal: number;
  /** Seu voto na votação aberta; `null` = ainda não votou (ou sem votação). */
  readonly myVote: HordeVoteChoice | null;
  readonly members: readonly HordeMemberView[];
}

/** Payload de `horde_result`: como acabou para você e o prêmio (já aplicado na conta). */
export interface HordeResultData {
  /** `left` = o grupo saiu pela votação (prêmio); `wiped` = todos mortos ("Finalizado"); `cancelled` = carregamento estourou. */
  readonly outcome: "left" | "wiped" | "cancelled";
  /** Horda alcançada. */
  readonly wave: number;
  readonly gold: number;
  readonly xp: number;
  /** Sacolas de horda recebidas (1 na saída; 0 nos outros). */
  readonly bags: number;
  /** Seu nível real depois do prêmio. */
  readonly level: number;
}

/** Payload de `horde_bag_result`: o que a sacola +`wave` deu (os itens já estão no `inventory`). */
export interface HordeBagResultData {
  readonly wave: number;
  readonly items: readonly ItemView[];
  /** Fragmentos de rubi somados. */
  readonly fragments: number;
}

/** Payload de `welcome.horde`: o raio do muro redondo da arena da Horda (predição, `constrainArena` com lado 0). */
export interface HordeWelcome {
  readonly radius: number;
}

// --- Coliseu ([JOGO-28]). ATENÇÃO: espelho em mmo-client/scripts/network/protocol.gd e na tela do Coliseu. ---

/**
 * Payload de `colosseum_queue`: só o modo. Quem entra vai com as peças que está vestindo (o servidor lê da conta); a
 * mão decide o papel (Curandeiro = healer).
 */
export interface ColosseumQueueData {
  readonly mode: ColosseumMode;
}

/** Pontos por modo. */
export type ColosseumModePoints = Readonly<Record<ColosseumMode, number>>;

/** Payload de `colosseum_info` (tela do Coliseu). */
export interface ColosseumInfoData {
  /** Seu ranking em cada modo. */
  readonly rating: ColosseumModePoints;
  /** Pontos de Coliseu juntados. */
  readonly points: number;
  /** Segundos até poder entrar na fila de novo (0 = livre). */
  readonly banSeconds: number;
  /** Modo da fila em que você está esperando; `null` = fora da fila. */
  readonly queued: ColosseumMode | null;
  /** Quantos esperam em cada fila. */
  readonly waiting: ColosseumModePoints;
  /** Partidas premiadas hoje e o teto do dia. */
  readonly rewardsToday: number;
  readonly rewardsLimit: number;
}

/** Payload de `colosseum_found`: a partida e quantos segundos para aceitar. */
export interface ColosseumFoundData {
  readonly mode: ColosseumMode;
  readonly seconds: number;
  /** Jogadores na partida (quantos precisam aceitar). */
  readonly total: number;
}

/** Payload de `colosseum_accept_status`. */
export interface ColosseumAcceptStatusData {
  readonly accepted: number;
  readonly total: number;
}

/**
 * Payload de `colosseum_cancelled`: `you_refused` = você recusou/deixou passar/saiu da praça (saiu da fila);
 * `other_refused` = outro recusou (você voltou à frente da fila).
 */
export interface ColosseumCancelledData {
  readonly reason: "you_refused" | "other_refused";
  /** Voltou para a fila. */
  readonly requeued: boolean;
  /** Bloqueio novo por recusas seguidas, em segundos (0 = nenhum). */
  readonly banSeconds: number;
}

/** Um jogador da partida como aparece no placar. */
export interface ColosseumMemberView {
  readonly id: string;
  readonly name: string;
  readonly build: ArenaBuild;
  /** Abandonou (fica morto até o fim). */
  readonly abandoned: boolean;
}

/** Payload de `colosseum_state`. */
export interface ColosseumStateData {
  readonly mode: ColosseumMode;
  /** Carregando (espera todos, até 30 s), contagem 3-2-1 (`prep`), round, pausa entre rounds ou fim. */
  readonly phase: "loading" | "prep" | "round" | "pause" | "over";
  /** Round atual (0 na preparação). */
  readonly round: number;
  /** Pontos do time 0 e do time 1. */
  readonly score: readonly [number, number];
  /** Segundos até a fase acabar. */
  readonly secondsLeft: number;
  /** Seu time. */
  readonly team: 0 | 1;
  /** Os dois times. */
  readonly teams: readonly [readonly ColosseumMemberView[], readonly ColosseumMemberView[]];
}

/** Payload de `colosseum_result`: como acabou para você e o prêmio (já aplicado na conta). */
export interface ColosseumResultData {
  readonly mode: ColosseumMode;
  readonly outcome: ColosseumOutcome;
  /** Anulada (abandono antes do fim do round 1): sem prêmio nem ranking. */
  readonly annulled: boolean;
  /** Time vencedor (`null` = empate/anulada). */
  readonly winner: 0 | 1 | null;
  readonly score: readonly [number, number];
  readonly gold: number;
  readonly xp: number;
  /** Pontos de Coliseu ganhos. */
  readonly points: number;
  /** Variação do ranking do modo (depois do piso 0). */
  readonly ratingDelta: number;
  /** Ranking novo do modo. */
  readonly rating: number;
  /** `false` = passou das 10 partidas premiadas do dia (só o ranking contou). */
  readonly rewarded: boolean;
  /** Seu nível real depois do prêmio. */
  readonly level: number;
}

/** Parte do `welcome` da arena. Metros. */
export interface ArenaWelcome {
  readonly radius: number;
  readonly team: 0 | 1;
  readonly barrierGap: number;
}

/**
 * Uma saída da zona no `welcome` ([MUN-07]): o arco na borda do mapa (no lobby, o portão no muro) que leva à zona `to`.
 * O cliente escreve a placa (nome e níveis; o lobby vem com 0 e 0) e desenha o arco fechado quando `closed`.
 * ATENÇÃO: lida em mmo-client/scripts/network/zone_exit.gd.
 */
export interface ExitView {
  readonly to: string;
  readonly name: string;
  readonly minLevel: number;
  readonly maxLevel: number;
  /** Meio do arco no chão (m). */
  readonly x: number;
  readonly z: number;
  /** Para onde o arco leva (graus): 0 = sul/+Z, 90 = leste/+X, 180 = norte/−Z, 270 = oeste/−X. */
  readonly facing: number;
  /** O mapa do outro lado ainda não existe ("Em breve"): não passa. */
  readonly closed: boolean;
}

/** Payload de `ranking_request`. */
export interface RankingRequestData {
  readonly category: RankingCategory;
  readonly period: RankingPeriod;
}

/** Uma linha de ranking: posição, id (jogador ou guilda), nome (ou "[TAG] Nome") e valor (XP ou jogadores mortos). */
export interface RankingRowView {
  readonly rank: number;
  readonly id: string;
  readonly name: string;
  readonly value: number;
}

/** Payload de `ranking` ([SOC-07]). */
export interface RankingData {
  readonly category: RankingCategory;
  readonly period: RankingPeriod;
  /** Top 100. */
  readonly rows: readonly RankingRowView[];
  /** A SUA linha (ou a da sua guilda nos rankings de guilda); `null` = ainda não pontuou / sem guilda. */
  readonly me: RankingRowView | null;
  /** Segundos até o período virar (0 = global, não vira). */
  readonly resetsIn: number;
  /** Há quantos segundos a tabela foi calculada (atualiza a cada {@link RANKING_REFRESH_SECONDS} s). */
  readonly age: number;
}

/** De quanto em quanto tempo (s) o servidor recalcula as tabelas de ranking (no máximo). */
export const RANKING_REFRESH_SECONDS = 60;

/** Payload de `player_guild`: a guilda nova de um jogador da zona (`null` = saiu/sem guilda). */
export interface PlayerGuildData {
  readonly id: string;
  readonly guildId: string | null;
  readonly guildTag: string | null;
}

/**
 * Payload de `castle_state` ([JOGO-29]): o castelo do mapa em que o jogador está. As partes pessoais (`captureEndsIn`,
 * `treasury`) mudam de quem recebe.
 * ATENÇÃO: espelho em mmo-client/scripts/network/castle_state.gd.
 */
export interface CastleStateData {
  /** Id do mapa (= da zona). */
  readonly mapId: string;
  /** Guilda dona (`null` = sem dono) com tag e nome (para o chip "Castelo [TAG]" e a bandeira). */
  readonly ownerGuildId: string | null;
  readonly ownerTag: string | null;
  readonly ownerName: string | null;
  /** Cavaleiros vivos e total (o boss conta). A bandeira aparece com 0 vivos. */
  readonly knightsAlive: number;
  readonly knightsTotal: number;
  /** A bandeira está de pé (todos os cavaleiros mortos)? */
  readonly flagActive: boolean;
  /** Quem está capturando agora (ids de jogador). */
  readonly capturers: readonly string[];
  /** Segundos que faltam para a captura de QUEM RECEBE terminar; `null` = ele não está capturando. */
  readonly captureEndsIn: number | null;
  /** Bolsas no baú (só a quantidade; o valor de cada uma é segredo de quem a leva). */
  readonly chestBags: number;
  /** Gold acumulado no cofre; só vai para membros da guilda dona (`null` para os outros). */
  readonly treasury: number | null;
  /**
   * Segundos (inteiro) até o próximo pagamento de bolsa (relógio global de 3 h desde o início do servidor); `null` = relógio
   * parado. O cliente conta sozinho entre as mensagens; o servidor reenvia quando o horário muda (cada pagamento).
   */
  readonly nextPayoutIn: number | null;
}

/** Uma bolsa no chão em `bag_state` (sem o valor). */
export interface BagDropView {
  readonly id: string;
  readonly x: number;
  readonly z: number;
}

/**
 * Payload de `bag_state` ([JOGO-29]): bolsas na zona. O círculo de PvP livre (`radius` m) acompanha cada carregador e cada
 * bolsa do chão.
 * ATENÇÃO: espelho em mmo-client/scripts/network/castle_state.gd (`BagState`).
 */
export interface BagStateData {
  /** Ids dos jogadores que carregam uma bolsa. */
  readonly carriers: readonly string[];
  readonly drops: readonly BagDropView[];
  /** Raio (m) do círculo de PvP livre. */
  readonly radius: number;
  /** Gold da bolsa que QUEM RECEBE carrega; `null` = não carrega. */
  readonly myGold: number | null;
  /** Segundos que faltam para QUEM RECEBE terminar de pegar uma bolsa do chão; `null` = não está pegando. */
  readonly pickupEndsIn: number | null;
}

/**
 * Tipos de aviso da bolsa em `bag_notice`. `attacked` ([JOGO-29]): atacam os cavaleiros do castelo da sua guilda (vai aos
 * membros online em qualquer zona; a frase traz o mapa).
 * */
export type BagNoticeKind = "dropped" | "delivered" | "attacked";

/** Payload de `bag_notice`: o aviso por chave ({@link TextFields}). */
export interface BagNoticeData extends TextFields {
  readonly kind: BagNoticeKind;
}

/**
 * Frequência (Hz) da mensagem `group_positions`. Baixa de propósito: é só para o mapa (1 pixel = 2 m, [CLI-11]);
 * andando a 5 m/s o membro anda ~2,5 m (pouco mais de 1 pixel) entre duas. O snapshot (20 Hz) fica intacto.
 * ATENÇÃO: mmo-client/scripts/network/protocol.gd (`GROUP_POSITIONS_HZ`; `Network.GROUP_POSITIONS_STALE_SECONDS` conta com ela).
 */
export const GROUP_POSITIONS_HZ = 2;

/** Posição de um membro do grupo no chão (m, 1 casa decimal; o mapa não precisa de altura nem de rotação). */
export interface GroupPositionView {
  readonly id: string;
  readonly x: number;
  readonly z: number;
}

/**
 * Payload de `group_positions`: os membros do seu grupo (na mesma zona) que NÃO estão no seu snapshot — longe da sua
 * área de interesse. Você mesmo e quem está perto não vêm. ATENÇÃO: lido em mmo-client/scripts/network/network.gd.
 */
export interface GroupPositionsData {
  readonly members: readonly GroupPositionView[];
}

/** Máximo de amigos por conta (proteção; mmo-docs [SOC-04]). */
export const MAX_FRIENDS = 100;

/** Segundos que um pedido de amizade espera resposta (como o convite de grupo); depois expira (aviso `expired`). */
export const FRIEND_REQUEST_SECONDS = 30;

/** Um amigo como vai na mensagem `friends`. ATENÇÃO: lido em mmo-client/scripts/network/network.gd (friends). */
export interface FriendView {
  readonly id: string;
  readonly name: string;
  /** Conectado no servidor agora (qualquer zona). Jogador fake de teste: sempre `true`. */
  readonly online: boolean;
}

/** Payload de `friends`: todos os seus amigos (online primeiro, depois por nome). */
export interface FriendsData {
  readonly friends: readonly FriendView[];
}

/** Payload de `friend_requested`. */
export interface FriendRequestedData {
  /** Quem pediu (responder com `friend_answer { fromId }`). */
  readonly fromId: string;
  readonly fromName: string;
  /** Segundos até o pedido expirar ({@link FRIEND_REQUEST_SECONDS}). */
  readonly expiresIn: number;
}

/**
 * Tipos de aviso de amizade (`friend_notice.code`): `accepted`/`rejected`/`expired` = resposta ao SEU pedido (o outro
 * aceitou, recusou ou não respondeu a tempo); `added` = você aceitou e agora são amigos; `removed` = você removeu
 * alguém dos amigos.
 */
export type FriendNoticeCode = "accepted" | "rejected" | "expired" | "added" | "removed";

/** Payload de `friend_notice`: o aviso por chave ({@link TextFields}) e de quem se trata. */
export interface FriendNoticeData extends TextFields {
  readonly code: FriendNoticeCode;
  readonly name: string;
}

/**
 * Entrada de uma entidade no snapshot (versão 22, [INFRA-11]): `id` + **só os campos que mudaram** desde o último
 * snapshot que QUEM RECEBE ganhou (todos, quando ela acabou de entrar na vista). Nome, corpo e roupa não vêm aqui:
 * vão no `welcome`/`player_joined` e no evento `look`.
 * ATENÇÃO: o cliente junta os campos aos que já conhece (mmo-client/scripts/network/network.gd, `_apply_snapshot`).
 */
export type SnapshotEntry = Pick<PlayerSnapshot, "id"> & Partial<Omit<PlayerSnapshot, "id">>;

/** Payload de `snapshot` (versão 22: por diferença, [INFRA-11]). */
export interface SnapshotData {
  /** Número do tick do servidor que gerou este estado. */
  readonly tick: number;
  /** Último `input.seq` de QUEM RECEBE que já foi aplicado (0 = nenhum). Base da reconciliação. */
  readonly ack: number;
  /**
   * Jogadores da vista de quem recebe (até `VIEW_RADIUS` m, no máximo `MAX_VIEW_PLAYERS`, `Zone.ts`; ele mesmo e o
   * alvo sempre) que **mudaram** neste tick. Quem está na vista e não veio está igual ao último envio.
   */
  readonly players: readonly SnapshotEntry[];
  /** Bonecos/monstros da vista que mudaram (mesma regra; no máximo `MAX_VIEW_NPCS`). */
  readonly npcs: readonly SnapshotEntry[];
  /** Ids que saíram da vista neste tick (longe, limite da multidão ou saíram da zona): o cliente esconde e congela. */
  readonly gone: readonly string[];
  /** O que aconteceu neste tick perto de quem recebe (dano, mortes, projéteis…); `look` vai para todos. */
  readonly events: readonly CombatEvent[];
  /** Dados só de quem recebe: só os campos que mudaram (objeto vazio = nada mudou). */
  readonly me: Partial<OwnStatus>;
}

/** Mensagem servidor → cliente. */
export type ServerMessage =
  | {
      readonly type: typeof ServerMessageType.AuthOk;
      readonly data: {
        /** Id do jogador desta conexão. */
        readonly playerId: string;
        /** Username exibido. */
        readonly username: string;
        /** Token a guardar no aparelho e mandar no próximo `resume`. */
        readonly sessionToken: string;
        /** Corpo escolhido; `null` = ainda não escolheu (o cliente mostra a tela de escolha antes do `join`). */
        readonly body: BodyType | null;
        /** Configuração social salva na conta (a tela de Configuração mostra; v15, [SOC-04]). */
        readonly social: SocialSettings;
        /** Da equipe dos tickets (moderador ou admin, [SOC-10]): o Menu → Tickets ganha a aba "Todos" (v49). */
        readonly staff: boolean;
        /** Conta admin: o campo do chat mostra a ajuda dos comandos `/` (v63, [JOGO-43]). */
        readonly admin: boolean;
      };
    }
  | { readonly type: typeof ServerMessageType.BodyChosen; readonly data: { readonly body: BodyType } }
  | { readonly type: typeof ServerMessageType.PasswordResetSent; readonly data: Record<string, never> }
  | { readonly type: typeof ServerMessageType.PasswordResetDone; readonly data: Record<string, never> }
  | {
      readonly type: typeof ServerMessageType.Welcome;
      readonly data: {
        readonly playerId: string;
        readonly zone: string;
        /** Tick atual do servidor (o cliente sincroniza o relógio da interpolação por ele). */
        readonly tick: number;
        /** Parâmetros da simulação compartilhada (o cliente usa os do servidor, não os dele). */
        readonly sim: SimParams;
        /** Jogadores podem ser atacados nesta zona. */
        readonly pvp: boolean;
        readonly players: readonly PlayerInfo[];
        /** Bonecos/monstros da zona. */
        readonly npcs: readonly NpcSnapshot[];
        /** Baús dos acampamentos ([JOGO-19]). */
        readonly chests: readonly ChestView[];
        /** `arena` = instância do Coliseu ([JOGO-28]): o cliente troca para a cena da arena. Ausente = zona comum. */
        readonly kind?: "zone" | "arena" | "horde";
        /** Só na arena: raio do muro, o seu time e a folga da barreira (predição, `constrainArena`). */
        readonly arena?: ArenaWelcome;
        /** Só na Horda ([JOGO-42]): raio do muro redondo (`kind` = `"horde"`). */
        readonly horde?: HordeWelcome;
        /** Saídas da zona ([MUN-07]): arcos na borda dos mapas e portões do lobby; vazio = nenhuma (arena). */
        readonly exits: readonly ExitView[];
        /** Pontos de coleta no chão da zona agora ([JOGO-34]). */
        readonly gatherNodes: readonly GatherNodeView[];
        /** Receitas da Fornalha e da Bancada de alquimia ([JOGO-34]). */
        readonly recipes: readonly RecipeView[];
      };
    }
  | { readonly type: typeof ServerMessageType.PlayerJoined; readonly data: { readonly player: PlayerInfo } }
  | { readonly type: typeof ServerMessageType.PlayerLeft; readonly data: { readonly id: string } }
  | { readonly type: typeof ServerMessageType.Snapshot; readonly data: SnapshotData }
  | { readonly type: typeof ServerMessageType.Inventory; readonly data: InventoryView }
  | { readonly type: typeof ServerMessageType.UpgradeResult; readonly data: UpgradeResultData }
  | { readonly type: typeof ServerMessageType.ChestLoot; readonly data: ChestLootData }
  | { readonly type: typeof ServerMessageType.FuseResult; readonly data: FuseResultData }
  | { readonly type: typeof ServerMessageType.Gather; readonly data: GatherData }
  | { readonly type: typeof ServerMessageType.GatherNodes; readonly data: GatherNodesData }
  | { readonly type: typeof ServerMessageType.Tutorial; readonly data: TutorialData }
  | { readonly type: typeof ServerMessageType.CraftResult; readonly data: CraftResultData }
  | { readonly type: typeof ServerMessageType.ConsumableUsed; readonly data: ConsumableUsedData }
  | { readonly type: typeof ServerMessageType.Shop; readonly data: ShopData }
  | { readonly type: typeof ServerMessageType.ShopResult; readonly data: ShopResultData }
  | { readonly type: typeof ServerMessageType.Premium; readonly data: PremiumData }
  | { readonly type: typeof ServerMessageType.PremiumResult; readonly data: PremiumResultData }
  | { readonly type: typeof ServerMessageType.PremiumHistoryList; readonly data: PremiumHistoryData }
  | { readonly type: typeof ServerMessageType.PremiumPriceChanged; readonly data: PremiumPriceChangedData }
  | { readonly type: typeof ServerMessageType.RenameResult; readonly data: RenameResultData }
  | { readonly type: typeof ServerMessageType.NpcSync; readonly data: NpcSyncData }
  | { readonly type: typeof ServerMessageType.HordeInfo; readonly data: HordeInfoData }
  | { readonly type: typeof ServerMessageType.HordeFound; readonly data: HordeFoundData }
  | { readonly type: typeof ServerMessageType.HordeAcceptStatus; readonly data: HordeAcceptStatusData }
  | { readonly type: typeof ServerMessageType.HordeCancelled; readonly data: HordeCancelledData }
  | { readonly type: typeof ServerMessageType.HordeState; readonly data: HordeStateData }
  | { readonly type: typeof ServerMessageType.HordeResult; readonly data: HordeResultData }
  | { readonly type: typeof ServerMessageType.HordeBagResult; readonly data: HordeBagResultData }
  | { readonly type: typeof ServerMessageType.ColosseumInfo; readonly data: ColosseumInfoData }
  | { readonly type: typeof ServerMessageType.ColosseumFound; readonly data: ColosseumFoundData }
  | { readonly type: typeof ServerMessageType.ColosseumAcceptStatus; readonly data: ColosseumAcceptStatusData }
  | { readonly type: typeof ServerMessageType.ColosseumCancelled; readonly data: ColosseumCancelledData }
  | { readonly type: typeof ServerMessageType.ColosseumState; readonly data: ColosseumStateData }
  | { readonly type: typeof ServerMessageType.ColosseumResult; readonly data: ColosseumResultData }
  | { readonly type: typeof ServerMessageType.Chat; readonly data: ChatData }
  | { readonly type: typeof ServerMessageType.MarketPage; readonly data: MarketPageData }
  | { readonly type: typeof ServerMessageType.MarketMineList; readonly data: MarketMineData }
  | { readonly type: typeof ServerMessageType.MarketResult; readonly data: MarketResultData }
  | { readonly type: typeof ServerMessageType.MarketSold; readonly data: MarketSoldData }
  | { readonly type: typeof ServerMessageType.TicketList; readonly data: TicketListData }
  | { readonly type: typeof ServerMessageType.TicketStaffList; readonly data: TicketStaffListData }
  | { readonly type: typeof ServerMessageType.TicketResult; readonly data: TicketResultData }
  | { readonly type: typeof ServerMessageType.TicketAnswered; readonly data: TicketAnsweredData }
  | { readonly type: typeof ServerMessageType.ChatRefused; readonly data: ChatRefusedData }
  | { readonly type: typeof ServerMessageType.AdminHint; readonly data: AdminHint }
  | { readonly type: typeof ServerMessageType.DeathReport; readonly data: DeathReportData }
  | { readonly type: typeof ServerMessageType.Attributes; readonly data: AttributesData }
  | { readonly type: typeof ServerMessageType.Group; readonly data: GroupData }
  | { readonly type: typeof ServerMessageType.GroupInvited; readonly data: GroupInvitedData }
  | { readonly type: typeof ServerMessageType.GroupNotice; readonly data: GroupNoticeData }
  | { readonly type: typeof ServerMessageType.GroupPositions; readonly data: GroupPositionsData }
  | { readonly type: typeof ServerMessageType.Friends; readonly data: FriendsData }
  | { readonly type: typeof ServerMessageType.FriendRequested; readonly data: FriendRequestedData }
  | { readonly type: typeof ServerMessageType.FriendNotice; readonly data: FriendNoticeData }
  | { readonly type: typeof ServerMessageType.SocialSettings; readonly data: SocialSettings }
  | { readonly type: typeof ServerMessageType.Guild; readonly data: GuildData }
  | { readonly type: typeof ServerMessageType.GuildInvited; readonly data: GuildInvitedData }
  | { readonly type: typeof ServerMessageType.GuildNotice; readonly data: GuildNoticeData }
  | { readonly type: typeof ServerMessageType.PlayerGuild; readonly data: PlayerGuildData }
  | { readonly type: typeof ServerMessageType.CastleState; readonly data: CastleStateData }
  | { readonly type: typeof ServerMessageType.BagState; readonly data: BagStateData }
  | { readonly type: typeof ServerMessageType.BagNotice; readonly data: BagNoticeData }
  | { readonly type: typeof ServerMessageType.Ranking; readonly data: RankingData }
  | { readonly type: typeof ServerMessageType.GuildList; readonly data: GuildListData }
  | { readonly type: typeof ServerMessageType.GuildInfo; readonly data: GuildInfoView }
  | { readonly type: typeof ServerMessageType.TradeRequested; readonly data: TradeRequestedData }
  | { readonly type: typeof ServerMessageType.TradeState; readonly data: TradeStateData }
  | { readonly type: typeof ServerMessageType.TradeDone; readonly data: TradeDoneData }
  | { readonly type: typeof ServerMessageType.TradeNotice; readonly data: TradeNoticeData }
  | { readonly type: typeof ServerMessageType.UpdateRequired; readonly data: UpdateRequiredData }
  | { readonly type: typeof ServerMessageType.Error; readonly data: ErrorData };

/** Serializa uma mensagem para enviar pelo WebSocket. */
export function encodeServerMessage(message: ServerMessage): string {
  return JSON.stringify(message);
}

/** `true` se `value` for um objeto simples (não null, não array). */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** `true` se `value` for um número finito (rejeita NaN, Infinity e não-números). */
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** `true` se `value` for string com até `max` caracteres. */
const isStringUpTo = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;

/** Versão do protocolo válida (inteiro). */
const isVersion = (value: unknown): value is number => isFiniteNumber(value) && Number.isInteger(value);

/**
 * Tamanho máximo aceito nos campos de texto de autenticação. É só um limite de formato (proteção);
 * as regras de verdade (ex.: senha até 72) ficam em `credentials.ts` e geram erros específicos.
 */
const MAX_AUTH_FIELD = 256;

/** Nome de plataforma aceito em {@link ClientBuild.platform} (o mesmo das pastas de `updates/`). */
const CLIENT_PLATFORM = /^[a-z]{1,16}$/;

/**
 * Lê o `client` opcional da autenticação: `undefined` sem o campo (cliente antigo/dev), `null` se vier fora do formato,
 * senão o {@link ClientBuild}.
 */
export function parseClientBuild(value: unknown): ClientBuild | null | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return null;
  const { platform, pack } = value;
  if (typeof platform !== "string" || !CLIENT_PLATFORM.test(platform)) return null;
  if (!isVersion(pack) || pack < 0) return null;
  return { platform, pack };
}

/** Valida o formato de `register`. */
export function parseRegisterData(data: unknown): RegisterData | null {
  if (!isRecord(data)) return null;
  const { version, username, email, password } = data;
  const client: ClientBuild | null | undefined = parseClientBuild(data["client"]);
  if (!isVersion(version) || client === null) return null;
  if (!isStringUpTo(username, MAX_AUTH_FIELD) || !isStringUpTo(email, MAX_AUTH_FIELD) || !isStringUpTo(password, MAX_AUTH_FIELD)) return null;
  return { version, username, email, password, ...(client === undefined ? {} : { client }) };
}

/** Valida o formato de `login`. */
export function parseLoginData(data: unknown): LoginData | null {
  if (!isRecord(data)) return null;
  const { version, login, password } = data;
  const client: ClientBuild | null | undefined = parseClientBuild(data["client"]);
  if (!isVersion(version) || client === null || !isStringUpTo(login, MAX_AUTH_FIELD) || !isStringUpTo(password, MAX_AUTH_FIELD)) return null;
  return { version, login, password, ...(client === undefined ? {} : { client }) };
}

/** Valida o formato de `password_reset_request`. */
export function parsePasswordResetRequestData(data: unknown): PasswordResetRequestData | null {
  if (!isRecord(data)) return null;
  const { version, login } = data;
  const client: ClientBuild | null | undefined = parseClientBuild(data["client"]);
  if (!isVersion(version) || client === null || !isStringUpTo(login, MAX_AUTH_FIELD)) return null;
  return { version, login, ...(client === undefined ? {} : { client }) };
}

/** Valida o formato de `password_reset_confirm` (código: até 16 caracteres; o conteúdo quem confere é o servidor). */
export function parsePasswordResetConfirmData(data: unknown): PasswordResetConfirmData | null {
  if (!isRecord(data)) return null;
  const { version, login, code, password } = data;
  const client: ClientBuild | null | undefined = parseClientBuild(data["client"]);
  if (!isVersion(version) || client === null || !isStringUpTo(login, MAX_AUTH_FIELD) || !isStringUpTo(code, 16) || !isStringUpTo(password, MAX_AUTH_FIELD)) return null;
  return { version, login, code, password, ...(client === undefined ? {} : { client }) };
}

/** Valida o formato de `resume`. */
export function parseResumeData(data: unknown): ResumeData | null {
  if (!isRecord(data)) return null;
  const { version, sessionToken } = data;
  const client: ClientBuild | null | undefined = parseClientBuild(data["client"]);
  if (!isVersion(version) || client === null || !isStringUpTo(sessionToken, 128) || sessionToken.length === 0) return null;
  return { version, sessionToken, ...(client === undefined ? {} : { client }) };
}

/** Valida o payload de `join`. */
export function parseJoinData(data: unknown): JoinData | null {
  if (!isRecord(data)) return null;
  const { zone } = data;
  if (typeof zone !== "string" || zone.length === 0 || zone.length > 64) return null;
  return { zone };
}

/** Valida o payload de `input`. A direção pode ter qualquer comprimento: a simulação normaliza. */
export function parseInputData(data: unknown): InputData | null {
  if (!isRecord(data)) return null;
  const { seq, x, z } = data;
  if (!isFiniteNumber(seq) || !Number.isInteger(seq) || seq < 1 || seq > MAX_INPUT_SEQ) return null;
  if (!isFiniteNumber(x) || !isFiniteNumber(z)) return null;
  return { seq, x, z };
}

/** Valida o payload de `equip`. */
export function parseEquipData(data: unknown): EquipData | null {
  if (!isRecord(data)) return null;
  const { uid } = data;
  if (typeof uid !== "string" || uid.length === 0 || uid.length > 64) return null;
  return { uid };
}

/** `true` se `value` é um nome de slot vestido. */
const isSlotName = (value: unknown): value is EquipSlotName =>
  typeof value === "string" && EQUIP_SLOT_NAMES.some((slot) => slot === value);

/** Valida o payload de `unequip`. */
/** `true` se `value` é um dos {@link BODY_TYPES}. */
export function isBodyType(value: unknown): value is BodyType {
  return typeof value === "string" && (BODY_TYPES as readonly string[]).includes(value);
}

export function parseChooseBodyData(data: unknown): ChooseBodyData | null {
  if (!isRecord(data)) return null;
  const { body, weapon } = data;
  if (!isBodyType(body)) return null;
  if (weapon === undefined || weapon === null) return { body, weapon: null };
  return typeof weapon === "string" && isStarterWeapon(weapon) ? { body, weapon } : null;
}

export function parseUnequipData(data: unknown): UnequipData | null {
  if (!isRecord(data)) return null;
  const { slot, index } = data;
  if (!isSlotName(slot)) return null;
  if (index === undefined || index === null) return { slot, index: null };
  return isBagIndex(index) ? { slot, index } : null;
}

/** Posição de vaga da mochila aceitável na rede (inteiro de 0 a 999; a regra do inventário confere o resto). */
const isBagIndex = (value: unknown): value is number => isFiniteNumber(value) && Number.isInteger(value) && value >= 0 && value < 1000;

/** Valida o payload de `upgrade`. */
/** Id curto e não vazio (baú, item do baú). */
function isShortId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64;
}

/** Valida o payload de `fuse`. */
export function parseFuseData(data: unknown): FuseData | null {
  if (!isRecord(data) || !isShortId(data["targetUid"])) return null;
  const list: unknown = data["materialUids"];
  if (Array.isArray(list)) {
    if (list.length === 0 || list.length > MAX_FUSE_BATCH || !list.every(isShortId)) return null;
    return { targetUid: data["targetUid"], materialUids: list };
  }
  if (!isShortId(data["materialUid"])) return null;
  return { targetUid: data["targetUid"], materialUids: [data["materialUid"]] };
}

/** Valida o payload de `chest_open`. */
export function parseChestRequestData(data: unknown): ChestRequestData | null {
  if (!isRecord(data) || !isShortId(data["chestId"])) return null;
  return { chestId: data["chestId"] };
}

/** Valida o payload de `chest_take`. */
export function parseChestTakeData(data: unknown): ChestTakeData | null {
  if (!isRecord(data) || !isShortId(data["chestId"]) || !isShortId(data["lootId"])) return null;
  return { chestId: data["chestId"], lootId: data["lootId"] };
}

export function parseUpgradeData(data: unknown): UpgradeData | null {
  if (!isRecord(data)) return null;
  const { uid, attribute } = data;
  if (typeof uid !== "string" || uid.length === 0 || uid.length > 64 || !isAttributeId(attribute)) return null;
  const stone: unknown = data["stone"];
  return { uid, attribute, stone: typeof stone === "string" && stone.length > 0 && stone.length <= 40 ? stone : null };
}

/** Valida o payload de `item_destroy`. */
export function parseItemDestroyData(data: unknown): ItemDestroyData | null {
  if (!isRecord(data)) return null;
  const { uid } = data;
  return typeof uid === "string" && uid.length > 0 && uid.length <= 64 ? { uid } : null;
}

/** Valida o payload de `gather_start`. */
export function parseGatherStartData(data: unknown): GatherStartData | null {
  if (!isRecord(data)) return null;
  const { nodeId } = data;
  return typeof nodeId === "string" && nodeId.length > 0 && nodeId.length <= 64 ? { nodeId } : null;
}

/** Valida o payload de `craft` (vezes inteiras de 1 a 999). */
export function parseCraftData(data: unknown): CraftData | null {
  if (!isRecord(data)) return null;
  const { recipe, times } = data;
  if (typeof recipe !== "string" || recipe.length === 0 || recipe.length > 64) return null;
  return isBagIndex(times) && times >= 1 ? { recipe, times } : null;
}

/** Valida o payload de `consumable_set` (carta 0 ou 1; poção = id ou null). */
export function parseConsumableSetData(data: unknown): ConsumableSetData | null {
  if (!isRecord(data)) return null;
  const { card, itemId } = data;
  if (card !== 0 && card !== 1) return null;
  if (itemId === null || itemId === undefined) return { card, itemId: null };
  return typeof itemId === "string" && itemId.length > 0 && itemId.length <= 64 ? { card, itemId } : null;
}

/** Valida o payload de `consumable_use` (carta 0 ou 1). */
export function parseConsumableUseData(data: unknown): ConsumableUseData | null {
  if (!isRecord(data)) return null;
  const { card } = data;
  return card === 0 || card === 1 ? { card } : null;
}

/** Valida o payload de `bag_split` (quantidade inteira 1 a 999; o limite real é da pilha, conferido no servidor). */
export function parseBagSplitData(data: unknown): BagSplitData | null {
  if (!isRecord(data)) return null;
  const { uid, amount } = data;
  if (typeof uid !== "string" || uid.length === 0 || uid.length > 64) return null;
  return isBagIndex(amount) && amount >= 1 ? { uid, amount } : null;
}

/** Valida o payload de `bag_move`. */
export function parseBagMoveData(data: unknown): BagMoveData | null {
  if (!isRecord(data)) return null;
  const { from, to } = data;
  return isBagIndex(from) && isBagIndex(to) ? { from, to } : null;
}

/** Número finito ou ausente/null (→ null). `undefined` no retorno = inválido. */
function optionalNumber(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return null;
  return isFiniteNumber(value) ? value : undefined;
}

/** Valida o payload de `cast`. */
export function parseCastData(data: unknown): CastData | null {
  if (!isRecord(data)) return null;
  const { abilityId, targetId } = data;
  if (typeof abilityId !== "string" || abilityId.length === 0 || abilityId.length > 64) return null;
  let target: string | null = null;
  if (targetId !== undefined && targetId !== null) {
    if (typeof targetId !== "string" || targetId.length === 0 || targetId.length > 64) return null;
    target = targetId;
  }
  const x: number | null | undefined = optionalNumber(data["x"]);
  const z: number | null | undefined = optionalNumber(data["z"]);
  const seq: number | null | undefined = optionalNumber(data["seq"]);
  if (x === undefined || z === undefined || seq === undefined) return null;
  if (seq !== null && (!Number.isInteger(seq) || seq < 1 || seq > MAX_INPUT_SEQ)) return null;
  return { abilityId, targetId: target, x, z, seq };
}

/** Valida o payload de `inspect`. */
export function parseInspectData(data: unknown): InspectData | null {
  if (!isRecord(data)) return null;
  const { playerId } = data;
  if (typeof playerId !== "string" || playerId.length === 0 || playerId.length > 64) return null;
  return { playerId };
}

/** Valida o payload de `group_invite`/`group_kick`. */
export function parseGroupTargetData(data: unknown): GroupTargetData | null {
  if (!isRecord(data)) return null;
  const { playerId } = data;
  if (typeof playerId !== "string" || playerId.length === 0 || playerId.length > 64) return null;
  return { playerId };
}

/** Valida o payload de `group_answer`. */
export function parseGroupAnswerData(data: unknown): GroupAnswerData | null {
  if (!isRecord(data)) return null;
  const { fromId, accept } = data;
  if (typeof fromId !== "string" || fromId.length === 0 || fromId.length > 64 || typeof accept !== "boolean") return null;
  return { fromId, accept };
}

/** Valida o payload de `friend_request`/`friend_remove`. */
export function parseFriendTargetData(data: unknown): FriendTargetData | null {
  if (!isRecord(data)) return null;
  const { playerId } = data;
  if (typeof playerId !== "string" || playerId.length === 0 || playerId.length > 64) return null;
  return { playerId };
}

/** Valida o payload de `friend_answer`. */
export function parseFriendAnswerData(data: unknown): FriendAnswerData | null {
  if (!isRecord(data)) return null;
  const { fromId, accept } = data;
  if (typeof fromId !== "string" || fromId.length === 0 || fromId.length > 64 || typeof accept !== "boolean") return null;
  return { fromId, accept };
}

/** `true` se `value` é uma opção da Configuração social (`always`/`hide`). */
export function isSocialVisibility(value: unknown): value is SocialVisibility {
  return SOCIAL_VISIBILITIES.some((v) => v === value);
}

/** `true` se `value` é uma opção de quem vê o perfil (`public`/`friends`/`nobody`). */
export function isProfileVisibility(value: unknown): value is ProfileVisibility {
  return PROFILE_VISIBILITIES.some((v) => v === value);
}

/** Valida o payload de `social_settings` (as cinco opções são obrigatórias). */
export function parseSocialSettings(data: unknown): SocialSettings | null {
  if (!isRecord(data)) return null;
  const { friendRequests, groupInvites, guildInvites, profile, tradeRequests } = data;
  if (!isSocialVisibility(friendRequests) || !isSocialVisibility(groupInvites) || !isSocialVisibility(guildInvites)) return null;
  if (!isProfileVisibility(profile) || !isSocialVisibility(tradeRequests)) return null;
  return { friendRequests, groupInvites, guildInvites, profile, tradeRequests };
}

/** Valida o payload de `guild_create` (formato; as regras do nome e da tag são de `src/social/guilds.ts`). */
export function parseGuildCreateData(data: unknown): GuildCreateData | null {
  if (!isRecord(data)) return null;
  const { name, tag, description } = data;
  if (typeof name !== "string" || name.length > 64 || typeof tag !== "string" || tag.length > 16) return null;
  if (description !== undefined && (typeof description !== "string" || description.length > 400)) return null;
  return { name, tag, description: typeof description === "string" ? description : "" };
}

/** Valida o payload de `guild_info` e `guild_request`. */
export function parseGuildIdData(data: unknown): GuildIdData | null {
  if (!isRecord(data)) return null;
  const { guildId } = data;
  if (typeof guildId !== "string" || guildId.length === 0 || guildId.length > 64) return null;
  return { guildId };
}

/** Valida o payload de `guild_request_answer`. */
export function parseGuildRequestAnswerData(data: unknown): GuildRequestAnswerData | null {
  if (!isRecord(data)) return null;
  const { playerId, accept } = data;
  if (typeof playerId !== "string" || playerId.length === 0 || playerId.length > 64 || typeof accept !== "boolean") return null;
  return { playerId, accept };
}

/** Valida o payload de `guild_description` (o tamanho final é conferido em `src/social/guilds.ts`). */
export function parseGuildDescriptionData(data: unknown): GuildDescriptionData | null {
  if (!isRecord(data)) return null;
  const { description } = data;
  if (typeof description !== "string" || description.length > 400) return null;
  return { description };
}

/** Valida o payload de `trade_request`. */
export function parseTradeTargetData(data: unknown): TradeTargetData | null {
  if (!isRecord(data)) return null;
  const { playerId } = data;
  if (typeof playerId !== "string" || playerId.length === 0 || playerId.length > 64) return null;
  return { playerId };
}

/** Valida o payload de `trade_answer`. */
export function parseTradeAnswerData(data: unknown): TradeAnswerData | null {
  if (!isRecord(data)) return null;
  const { fromId, accept } = data;
  if (typeof fromId !== "string" || fromId.length === 0 || fromId.length > 64 || typeof accept !== "boolean") return null;
  return { fromId, accept };
}

/** Valida o payload de `trade_offer` (formato; se os itens/moedas são seus é a troca que confere). */
export function parseTradeOfferData(data: unknown): TradeOfferData | null {
  if (!isRecord(data)) return null;
  const { uids, gold } = data;
  if (!Array.isArray(uids) || uids.length > TRADE_MAX_ITEMS) return null;
  const list: string[] = [];
  for (const uid of uids) {
    if (typeof uid !== "string" || uid.length === 0 || uid.length > 64 || list.includes(uid)) return null;
    list.push(uid);
  }
  if (typeof gold !== "number" || !Number.isSafeInteger(gold) || gold < 0) return null;
  return { uids: list, gold };
}

/** Valida o payload de `horde_vote`: `stay` ou `leave`. */
export function parseHordeVoteData(data: unknown): HordeVoteData | null {
  if (!isRecord(data)) return null;
  const choice: unknown = data["choice"];
  return choice === "stay" || choice === "leave" ? { choice } : null;
}

/** Valida o payload de `colosseum_queue`: modo conhecido. */
export function parseColosseumQueueData(data: unknown): ColosseumQueueData | null {
  if (!isRecord(data)) return null;
  const mode: unknown = data["mode"];
  return isColosseumMode(mode) ? { mode } : null;
}

/** Valida o payload de `ranking_request`. */
export function parseRankingRequestData(data: unknown): RankingRequestData | null {
  if (!isRecord(data)) return null;
  const { category, period } = data;
  const validCategory: RankingCategory | undefined = RANKING_CATEGORIES.find((c) => c === category);
  const validPeriod: RankingPeriod | undefined = RANKING_PERIODS.find((p) => p === period);
  if (validCategory === undefined || validPeriod === undefined) return null;
  return { category: validCategory, period: validPeriod };
}

/** Valida o payload de `guild_role`. */
export function parseGuildRoleData(data: unknown): GuildRoleData | null {
  if (!isRecord(data)) return null;
  const { playerId, role } = data;
  if (typeof playerId !== "string" || playerId.length === 0 || playerId.length > 64) return null;
  if (role !== "officer" && role !== "member") return null;
  return { playerId, role };
}

/**
 * Lê a Configuração social guardada no banco: ausente (conta antiga) ou estragada vira {@link DEFAULT_SOCIAL_SETTINGS}
 * (campo a campo).
 */
export function readSocialSettings(raw: unknown): SocialSettings {
  if (!isRecord(raw)) return DEFAULT_SOCIAL_SETTINGS;
  const { friendRequests, groupInvites, guildInvites, profile, tradeRequests } = raw;
  return {
    friendRequests: isSocialVisibility(friendRequests) ? friendRequests : DEFAULT_SOCIAL_SETTINGS.friendRequests,
    groupInvites: isSocialVisibility(groupInvites) ? groupInvites : DEFAULT_SOCIAL_SETTINGS.groupInvites,
    guildInvites: isSocialVisibility(guildInvites) ? guildInvites : DEFAULT_SOCIAL_SETTINGS.guildInvites,
    profile: isProfileVisibility(profile) ? profile : DEFAULT_SOCIAL_SETTINGS.profile,
    tradeRequests: isSocialVisibility(tradeRequests) ? tradeRequests : DEFAULT_SOCIAL_SETTINGS.tradeRequests,
  };
}

/**
 * Decodifica e valida uma mensagem de texto vinda da rede (não confiável).
 * @returns a mensagem tipada, ou `null` se o JSON, o tipo ou o payload forem inválidos.
 */
export function parseClientMessage(text: string): ClientMessage | null {
  let decoded: unknown;
  try {
    decoded = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(decoded)) return null;
  const raw: unknown = decoded["data"];

  switch (decoded["type"]) {
    case ClientMessageType.Register: {
      const data = parseRegisterData(raw);
      return data === null ? null : { type: ClientMessageType.Register, data };
    }
    case ClientMessageType.Login: {
      const data = parseLoginData(raw);
      return data === null ? null : { type: ClientMessageType.Login, data };
    }
    case ClientMessageType.Resume: {
      const data = parseResumeData(raw);
      return data === null ? null : { type: ClientMessageType.Resume, data };
    }
    case ClientMessageType.Logout:
      return { type: ClientMessageType.Logout, data: {} };
    case ClientMessageType.PasswordResetRequest: {
      const data = parsePasswordResetRequestData(raw);
      return data === null ? null : { type: ClientMessageType.PasswordResetRequest, data };
    }
    case ClientMessageType.PasswordResetConfirm: {
      const data = parsePasswordResetConfirmData(raw);
      return data === null ? null : { type: ClientMessageType.PasswordResetConfirm, data };
    }
    case ClientMessageType.KeepAlive:
      return { type: ClientMessageType.KeepAlive, data: {} };
    case ClientMessageType.ChooseBody: {
      const data = parseChooseBodyData(raw);
      return data === null ? null : { type: ClientMessageType.ChooseBody, data };
    }
    case ClientMessageType.Join: {
      const data = parseJoinData(raw);
      return data === null ? null : { type: ClientMessageType.Join, data };
    }
    case ClientMessageType.Input: {
      const data = parseInputData(raw);
      return data === null ? null : { type: ClientMessageType.Input, data };
    }
    case ClientMessageType.Equip: {
      const data = parseEquipData(raw);
      return data === null ? null : { type: ClientMessageType.Equip, data };
    }
    case ClientMessageType.Unequip: {
      const data = parseUnequipData(raw);
      return data === null ? null : { type: ClientMessageType.Unequip, data };
    }
    case ClientMessageType.BagMove: {
      const data = parseBagMoveData(raw);
      return data === null ? null : { type: ClientMessageType.BagMove, data };
    }
    case ClientMessageType.BagSplit: {
      const data = parseBagSplitData(raw);
      return data === null ? null : { type: ClientMessageType.BagSplit, data };
    }
    case ClientMessageType.ItemDestroy: {
      const data = parseItemDestroyData(raw);
      return data === null ? null : { type: ClientMessageType.ItemDestroy, data };
    }
    case ClientMessageType.GatherStart: {
      const data = parseGatherStartData(raw);
      return data === null ? null : { type: ClientMessageType.GatherStart, data };
    }
    case ClientMessageType.Craft: {
      const data = parseCraftData(raw);
      return data === null ? null : { type: ClientMessageType.Craft, data };
    }
    case ClientMessageType.ConsumableSet: {
      const data = parseConsumableSetData(raw);
      return data === null ? null : { type: ClientMessageType.ConsumableSet, data };
    }
    case ClientMessageType.ConsumableUse: {
      const data = parseConsumableUseData(raw);
      return data === null ? null : { type: ClientMessageType.ConsumableUse, data };
    }
    case ClientMessageType.ShopOpen:
      return { type: ClientMessageType.ShopOpen, data: {} };
    case ClientMessageType.ShopBuy: {
      if (!isRecord(raw)) return null;
      const { itemId } = raw;
      return typeof itemId === "string" && itemId.length > 0 && itemId.length <= 64 ? { type: ClientMessageType.ShopBuy, data: { itemId } } : null;
    }
    case ClientMessageType.PremiumOpen:
      return { type: ClientMessageType.PremiumOpen, data: {} };
    case ClientMessageType.PremiumHistory:
      return { type: ClientMessageType.PremiumHistory, data: {} };
    case ClientMessageType.PremiumBuy: {
      if (!isRecord(raw)) return null;
      const { productId, expectedPrice } = raw;
      return isPremiumId(productId) && isPrice(expectedPrice) ? { type: ClientMessageType.PremiumBuy, data: { productId, expectedPrice } } : null;
    }
    case ClientMessageType.PremiumRename: {
      if (!isRecord(raw)) return null;
      const { username, expectedPrice } = raw;
      return typeof username === "string" && username.length > 0 && username.length <= 64 && isPrice(expectedPrice)
        ? { type: ClientMessageType.PremiumRename, data: { username, expectedPrice } }
        : null;
    }
    case ClientMessageType.WardrobeSet: {
      if (!isRecord(raw)) return null;
      const { kind, set, cosmeticId } = raw;
      if (kind !== "set" && kind !== "weapon" && kind !== "aura" && kind !== "trail") return null;
      const setOk: boolean = set === null || set === undefined || (typeof set === "string" && set.length <= 32);
      const idOk: boolean = cosmeticId === null || isPremiumId(cosmeticId);
      if (!setOk || !idOk) return null;
      return { type: ClientMessageType.WardrobeSet, data: { kind, set: typeof set === "string" ? set : null, cosmeticId: typeof cosmeticId === "string" ? cosmeticId : null } };
    }
    case ClientMessageType.PremiumPack: {
      const packId: unknown = isRecord(raw) ? raw["packId"] : undefined;
      return isPremiumId(packId) ? { type: ClientMessageType.PremiumPack, data: { packId } } : null;
    }
    case ClientMessageType.ShopSell: {
      const data = parseItemDestroyData(raw);
      return data === null ? null : { type: ClientMessageType.ShopSell, data };
    }
    case ClientMessageType.StoragePut: {
      const data = parseItemDestroyData(raw);
      return data === null ? null : { type: ClientMessageType.StoragePut, data };
    }
    case ClientMessageType.StorageTake: {
      const data = parseItemDestroyData(raw);
      return data === null ? null : { type: ClientMessageType.StorageTake, data };
    }
    case ClientMessageType.StorageBuyTab:
      return { type: ClientMessageType.StorageBuyTab, data: {} };
    case ClientMessageType.MarketList: {
      if (!isRecord(raw)) return null;
      const { query, slot, sort, page } = raw;
      if (typeof query !== "string" || query.length > 64 || (sort !== "price" && sort !== "new")) return null;
      if (typeof page !== "number" || !Number.isInteger(page) || page < 0 || page > 10_000) return null;
      const safeSlot: EquipSlotName | null = slot === "hand" || slot === "head" || slot === "chest" || slot === "feet" ? slot : null;
      return { type: ClientMessageType.MarketList, data: { query, slot: safeSlot, sort, page } };
    }
    case ClientMessageType.MarketMine:
      return { type: ClientMessageType.MarketMine, data: {} };
    case ClientMessageType.MarketSell: {
      if (!isRecord(raw)) return null;
      const { uid, price } = raw;
      if (typeof uid !== "string" || uid.length === 0 || uid.length > 64 || typeof price !== "number" || !Number.isFinite(price)) return null;
      return { type: ClientMessageType.MarketSell, data: { uid, price } };
    }
    case ClientMessageType.MarketBuy:
    case ClientMessageType.MarketCancel: {
      if (!isRecord(raw)) return null;
      const { listingId } = raw;
      if (typeof listingId !== "string" || listingId.length === 0 || listingId.length > 128) return null;
      return decoded["type"] === ClientMessageType.MarketBuy
        ? { type: ClientMessageType.MarketBuy, data: { listingId } }
        : { type: ClientMessageType.MarketCancel, data: { listingId } };
    }
    case ClientMessageType.TicketCreate: {
      if (!isRecord(raw)) return null;
      const { kind, title, text, device } = raw;
      // Os textos são limpos e medidos no servidor (`cleanTicketText`); aqui só barra o absurdo.
      if (!isTicketKind(kind) || typeof title !== "string" || title.length > 200 || typeof text !== "string" || text.length > 3000) return null;
      const safeDevice: string = typeof device === "string" ? device.slice(0, 120) : "";
      return { type: ClientMessageType.TicketCreate, data: { kind, title, text, device: safeDevice } };
    }
    case ClientMessageType.TicketList:
      return { type: ClientMessageType.TicketList, data: {} };
    case ClientMessageType.TicketStaffList:
      return { type: ClientMessageType.TicketStaffList, data: {} };
    case ClientMessageType.TicketProgress:
    case ClientMessageType.TicketClose: {
      if (!isRecord(raw)) return null;
      const { ticketId, reply } = raw;
      if (typeof ticketId !== "string" || ticketId.length === 0 || ticketId.length > 128) return null;
      if (decoded["type"] === ClientMessageType.TicketProgress) return { type: ClientMessageType.TicketProgress, data: { ticketId } };
      return typeof reply === "string" && reply.length <= 3000 ? { type: ClientMessageType.TicketClose, data: { ticketId, reply } } : null;
    }
    case ClientMessageType.ChatSend: {
      if (!isRecord(raw)) return null;
      const { channel, text, to } = raw;
      // O texto é limpo e medido no servidor (`cleanChatText`); aqui só barra o absurdo (1 KB).
      if (!isChatChannel(channel) || typeof text !== "string" || text.length > 1000) return null;
      if (to !== undefined && to !== null && (typeof to !== "string" || to.length > 64)) return null;
      return { type: ClientMessageType.ChatSend, data: { channel, text, to: typeof to === "string" ? to : null } };
    }
    case ClientMessageType.AdminHint: {
      if (!isRecord(raw)) return null;
      const { text } = raw;
      return typeof text === "string" && text.length <= 300 ? { type: ClientMessageType.AdminHint, data: { text } } : null;
    }
    case ClientMessageType.Upgrade: {
      const data = parseUpgradeData(raw);
      return data === null ? null : { type: ClientMessageType.Upgrade, data };
    }
    case ClientMessageType.TutorialAck: {
      const step: unknown = isRecord(raw) ? raw["step"] : undefined;
      return typeof step === "number" && Number.isInteger(step) && step >= 0 && step <= 99 ? { type: ClientMessageType.TutorialAck, data: { step } } : null;
    }
    case ClientMessageType.Respawn:
      return { type: ClientMessageType.Respawn, data: {} };
    case ClientMessageType.Recall:
      return { type: ClientMessageType.Recall, data: {} };
    case ClientMessageType.CastleCapture:
      return { type: ClientMessageType.CastleCapture, data: {} };
    case ClientMessageType.CastleCaptureCancel:
      return { type: ClientMessageType.CastleCaptureCancel, data: {} };
    case ClientMessageType.CastleTakeBag:
      return { type: ClientMessageType.CastleTakeBag, data: {} };
    case ClientMessageType.BagPickup:
      return { type: ClientMessageType.BagPickup, data: {} };
    case ClientMessageType.BagPickupCancel:
      return { type: ClientMessageType.BagPickupCancel, data: {} };
    case ClientMessageType.BagSort:
      return { type: ClientMessageType.BagSort, data: {} };
    case ClientMessageType.Fuse: {
      const data = parseFuseData(raw);
      return data === null ? null : { type: ClientMessageType.Fuse, data };
    }
    case ClientMessageType.ChestOpen: {
      const data = parseChestRequestData(raw);
      return data === null ? null : { type: ClientMessageType.ChestOpen, data };
    }
    case ClientMessageType.ChestTake: {
      const data = parseChestTakeData(raw);
      return data === null ? null : { type: ClientMessageType.ChestTake, data };
    }
    case ClientMessageType.ChestTakeAll: {
      const data = parseChestRequestData(raw);
      return data === null ? null : { type: ClientMessageType.ChestTakeAll, data };
    }
    case ClientMessageType.Cast: {
      const data = parseCastData(raw);
      return data === null ? null : { type: ClientMessageType.Cast, data };
    }
    case ClientMessageType.Inspect: {
      const data = parseInspectData(raw);
      return data === null ? null : { type: ClientMessageType.Inspect, data };
    }
    case ClientMessageType.GroupInvite: {
      const data = parseGroupTargetData(raw);
      return data === null ? null : { type: ClientMessageType.GroupInvite, data };
    }
    case ClientMessageType.GroupAnswer: {
      const data = parseGroupAnswerData(raw);
      return data === null ? null : { type: ClientMessageType.GroupAnswer, data };
    }
    case ClientMessageType.GroupKick: {
      const data = parseGroupTargetData(raw);
      return data === null ? null : { type: ClientMessageType.GroupKick, data };
    }
    case ClientMessageType.GroupLeave:
      return { type: ClientMessageType.GroupLeave, data: {} };
    case ClientMessageType.FriendRequest: {
      const data = parseFriendTargetData(raw);
      return data === null ? null : { type: ClientMessageType.FriendRequest, data };
    }
    case ClientMessageType.FriendAnswer: {
      const data = parseFriendAnswerData(raw);
      return data === null ? null : { type: ClientMessageType.FriendAnswer, data };
    }
    case ClientMessageType.FriendRemove: {
      const data = parseFriendTargetData(raw);
      return data === null ? null : { type: ClientMessageType.FriendRemove, data };
    }
    case ClientMessageType.SocialSettings: {
      const data = parseSocialSettings(raw);
      return data === null ? null : { type: ClientMessageType.SocialSettings, data };
    }
    case ClientMessageType.GuildCreate: {
      const data = parseGuildCreateData(raw);
      return data === null ? null : { type: ClientMessageType.GuildCreate, data };
    }
    case ClientMessageType.GuildInvite: {
      const data = parseGroupTargetData(raw);
      return data === null ? null : { type: ClientMessageType.GuildInvite, data };
    }
    case ClientMessageType.GuildAnswer: {
      const data = parseFriendAnswerData(raw);
      return data === null ? null : { type: ClientMessageType.GuildAnswer, data };
    }
    case ClientMessageType.GuildLeave:
      return { type: ClientMessageType.GuildLeave, data: {} };
    case ClientMessageType.GuildKick: {
      const data = parseGroupTargetData(raw);
      return data === null ? null : { type: ClientMessageType.GuildKick, data };
    }
    case ClientMessageType.GuildRole: {
      const data = parseGuildRoleData(raw);
      return data === null ? null : { type: ClientMessageType.GuildRole, data };
    }
    case ClientMessageType.GuildList: {
      // Cliente antigo manda `{}`: vira busca vazia.
      const query: unknown = isRecord(raw) ? raw["query"] : undefined;
      if (query !== undefined && (typeof query !== "string" || query.length > 40)) return null;
      return { type: ClientMessageType.GuildList, data: { query: typeof query === "string" ? query : "" } };
    }
    case ClientMessageType.GuildInfo: {
      const data = parseGuildIdData(raw);
      return data === null ? null : { type: ClientMessageType.GuildInfo, data };
    }
    case ClientMessageType.GuildRequest: {
      const data = parseGuildIdData(raw);
      return data === null ? null : { type: ClientMessageType.GuildRequest, data };
    }
    case ClientMessageType.GuildRequestAnswer: {
      const data = parseGuildRequestAnswerData(raw);
      return data === null ? null : { type: ClientMessageType.GuildRequestAnswer, data };
    }
    case ClientMessageType.GuildDescription: {
      const data = parseGuildDescriptionData(raw);
      return data === null ? null : { type: ClientMessageType.GuildDescription, data };
    }
    case ClientMessageType.RankingRequest: {
      const data = parseRankingRequestData(raw);
      return data === null ? null : { type: ClientMessageType.RankingRequest, data };
    }
    case ClientMessageType.TradeRequest: {
      const data = parseTradeTargetData(raw);
      return data === null ? null : { type: ClientMessageType.TradeRequest, data };
    }
    case ClientMessageType.TradeAnswer: {
      const data = parseTradeAnswerData(raw);
      return data === null ? null : { type: ClientMessageType.TradeAnswer, data };
    }
    case ClientMessageType.TradeOffer: {
      const data = parseTradeOfferData(raw);
      return data === null ? null : { type: ClientMessageType.TradeOffer, data };
    }
    case ClientMessageType.TradeConfirm:
      return { type: ClientMessageType.TradeConfirm, data: {} };
    case ClientMessageType.TradeCancel:
      return { type: ClientMessageType.TradeCancel, data: {} };
    case ClientMessageType.HordeOpen:
      return { type: ClientMessageType.HordeOpen, data: {} };
    case ClientMessageType.HordeQueue:
      return { type: ClientMessageType.HordeQueue, data: {} };
    case ClientMessageType.HordeLeave:
      return { type: ClientMessageType.HordeLeave, data: {} };
    case ClientMessageType.HordeAccept:
      return { type: ClientMessageType.HordeAccept, data: {} };
    case ClientMessageType.HordeDecline:
      return { type: ClientMessageType.HordeDecline, data: {} };
    case ClientMessageType.HordeReady:
      return { type: ClientMessageType.HordeReady, data: {} };
    case ClientMessageType.HordeVote: {
      const data = parseHordeVoteData(raw);
      return data === null ? null : { type: ClientMessageType.HordeVote, data };
    }
    case ClientMessageType.HordeBagOpen: {
      const data = parseItemDestroyData(raw);
      return data === null ? null : { type: ClientMessageType.HordeBagOpen, data };
    }
    case ClientMessageType.ColosseumOpen:
      return { type: ClientMessageType.ColosseumOpen, data: {} };
    case ClientMessageType.ColosseumQueue: {
      const data = parseColosseumQueueData(raw);
      return data === null ? null : { type: ClientMessageType.ColosseumQueue, data };
    }
    case ClientMessageType.ColosseumLeave:
      return { type: ClientMessageType.ColosseumLeave, data: {} };
    case ClientMessageType.ColosseumAccept:
      return { type: ClientMessageType.ColosseumAccept, data: {} };
    case ClientMessageType.ColosseumDecline:
      return { type: ClientMessageType.ColosseumDecline, data: {} };
    case ClientMessageType.ColosseumReady:
      return { type: ClientMessageType.ColosseumReady, data: {} };
    case ClientMessageType.ColosseumLeaveMatch:
      return { type: ClientMessageType.ColosseumLeaveMatch, data: {} };
    default:
      return null;
  }
}
