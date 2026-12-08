import type { CampConfig, DummyConfig, FakePlayerConfig, ZoneConfig } from "./Zone.js";
import { SAFE_ZONE_HALF } from "../combat/pvp.js";
import type { TeleportDestination } from "../net/protocol.js";
import { parseZoneMap, type MonsterKind, type MonsterSpawn, type ZoneMapData } from "./zoneMap.js";
// Monstros e acampamentos do mapa 0-40: exportados do spawn.blend ([ART-10]); o visual é o mapa voxel do mmo-create
// ([CRIA-10]), nos mesmos lugares. Importado (não lido do disco) para o `tsx watch` recarregar sozinho.
import map040File from "./maps/map_0_40.json" with { type: "json" };
import { map040GatherNodes } from "./gathering.js";

/**
 * Metade do lado do mapa 0-40 em metros (área andável 300 m × 300 m centrada na origem). Ver mmo-docs [MUN-03].
 *
 * ATENÇÃO: precisa bater com ZONE_HALF_SIZE em mmo-client/scripts/world/world_constants.gd.
 */
export const ZONE_HALF_SIZE = 150;

/**
 * Ids das zonas ([MUN-06]): o **lobby** (castelo com a praça, Mercador, Armazém, Ferreiro; sem PvP) e o **mapa 0-40**.
 * ATENÇÃO: = ZoneCatalog em mmo-client/scripts/world/zone_catalog.gd; o cliente entra pelo lobby
 * (NetworkConfig.ZONE_ID).
 */
export const LOBBY_ZONE_ID = "lobby";
export const MAP_0_40_ZONE_ID = "map_0_40";

/**
 * Lobby ([MUN-06], mapa voxel [CRIA-11]): muro redondo (m) dentro da muralha do castelo e o raio dos encaixes redondos
 * da praça (as estações e o lugar de nascer ficam neles). ATENÇÃO: = jobs/lobby-voxel no mmo-create.
 */
export const LOBBY_WALL_RADIUS = 16.5;
const LOBBY_SOCKET_RADIUS = 6.8;

/** Ponto do encaixe no ângulo `degrees` (0 = sul/+Z, 90 = leste/+X, 180 = norte), em metros, arredondado a cm. */
function lobbySocket(degrees: number, radius: number = LOBBY_SOCKET_RADIUS): { readonly x: number; readonly z: number } {
  const angle: number = (degrees * Math.PI) / 180;
  return { x: Math.round(Math.sin(angle) * radius * 100) / 100, z: Math.round(Math.cos(angle) * radius * 100) / 100 };
}

/**
 * Vida (no nível 0, antes da vantagem de +20% do monstro), velocidade (m/s) e tempo para reaparecer (s) dos zumbis.
 * Percepção e desistência são de cada zumbi (Custom Properties no Blender, [ART-10]). Vida e dano acertados pelos
 * alvos do balanceamento ([JOGO-31], `test/balance.test.ts`): 1 zumbi do seu nível morre em ~8–12 s e mata em
 * ~10–15 s. > mudança (2026-11-29): eram 150 / 100 de vida e dano × 0,5 provisório.
 */
export const ZOMBIE_FIGHTER_HP = 100;
export const ZOMBIE_SHOOTER_HP = 70;
/** Velocidade (m/s) do zumbi: abaixo dos 5 do jogador (dá para fugir), mas alcança quem anda distraído ([JOGO-32]). */
const ZOMBIE_SPEED = 4.5;
const ZOMBIE_RESPAWN_SECONDS = 10;
/** Dano dos zumbis (× o dano dos golpes deles em `MONSTER_ABILITIES`): força cheia desde o balanceamento. */
export const ZOMBIE_DAMAGE_MULTIPLIER = 1;
/**
 * Chefe ([JOGO-18]): zumbi gigante (escala do Blender). Vida × {@link BOSS_HP_MULTIPLIER} da do lutador, dano ×
 * {@link BOSS_DAMAGE_MULTIPLIER}, XP e moedas × {@link BOSS_REWARD_MULTIPLIER}, demora
 * {@link BOSS_RESPAWN_SECONDS} s para voltar e anda um pouco mais devagar. Pensado para grupo (ou solo bem acima do
 * nível dele).
 */
export const BOSS_HP_MULTIPLIER = 8;
export const BOSS_DAMAGE_MULTIPLIER = 1.5;
const BOSS_REWARD_MULTIPLIER = 10;
const BOSS_RESPAWN_SECONDS = 120;
const BOSS_SPEED = 4;

/**
 * Zumbi do tipo [spawn.kind] no lugar e no nível de [spawn] ([JOGO-13], [JOGO-18]). **Não segura arma**: o lutador
 * bate com a mão (Soco de zumbi + Pancadão), o cuspidor (`shooter`) cospe de longe (Cuspe + Bola de gosma); o chefe
 * (`boss`) é um lutador gigante com Murro gigante + Pisão. Vida, dano e XP crescem com o nível ([JOGO-12]).
 */
function zombie(spawn: MonsterSpawn): DummyConfig {
  const kind: MonsterKind = spawn.kind;
  const fighter: boolean = kind === "fighter";
  const boss: boolean = spawn.boss;
  const defaultName: string = boss ? "Chefe zumbi" : fighter ? "Zumbi lutador" : "Zumbi cuspidor";
  const baseHp: number = fighter ? ZOMBIE_FIGHTER_HP : ZOMBIE_SHOOTER_HP;
  return {
    id: spawn.id,
    name: spawn.name.length > 0 ? spawn.name : defaultName,
    x: spawn.x,
    z: spawn.z,
    level: spawn.level,
    maxHp: boss ? baseHp * BOSS_HP_MULTIPLIER : baseHp,
    respawnSeconds: boss ? BOSS_RESPAWN_SECONDS : ZOMBIE_RESPAWN_SECONDS,
    damageMultiplier: boss ? BOSS_DAMAGE_MULTIPLIER : ZOMBIE_DAMAGE_MULTIPLIER,
    scale: spawn.scale,
    boss,
    rewardMultiplier: boss ? BOSS_REWARD_MULTIPLIER : 1,
    // Modelo do zumbi (pele verde, roupa rasgada); sem equipamento e sem arma (bate com a mão).
    body: "zombie",
    look: { hand: null, head: null, chest: null, feet: null },
    behavior: {
      kind: "zombie",
      role: boss ? "boss" : fighter ? "melee" : "ranged",
      attack: boss ? "boss_smash" : fighter ? "zombie_punch" : "zombie_spit",
      ability: boss ? "boss_stomp" : fighter ? "zombie_bash" : "acid_glob",
      aggroRadius: spawn.perception,
      leashRadius: spawn.resetRange,
      speed: boss ? BOSS_SPEED : ZOMBIE_SPEED,
    },
  };
}

/** Acampamentos do mapa [map] para a zona: onde fica o baú e os ids dos monstros de cada um ([JOGO-19]). */
export function campsOf(map: ZoneMapData): CampConfig[] {
  return map.camps.map((camp) => ({
    id: camp.id,
    x: camp.x,
    z: camp.z,
    monsterIds: map.monsters.filter((monster) => monster.camp === camp.id).map((monster) => monster.id),
  }));
}

/** Mapa 0-40 (validado: erro ao subir se o arquivo estiver errado). */
const MAP_0_40: ZoneMapData = parseZoneMap(map040File, ZONE_HALF_SIZE);

/**
 * Bonecos de treino e NPCs de teste que existem ([JOGO-05], [JOGO-11]), sem lugar: entram na zona só os que estão no
 * mapa do Blender (cilindro com `(id)` no nome), na posição de lá. Os que não estão no mapa ficam de fora.
 */
const TEST_NPCS: readonly Omit<DummyConfig, "x" | "z">[] = [
  { id: "dummy_1", name: "Boneco de treino" },
  { id: "dummy_2", name: "Boneco de treino" },
  { id: "dummy_3", name: "Boneco de treino" },
  // Saco de pancadas: leva os tiros do atirador, não morre, dá para curar.
  { id: "test_bag", name: "Saco de pancadas", behavior: { kind: "punchingBag", regenDelaySeconds: 5, regenPerSecond: 40 } },
  // Atirador: humano invulnerável, alterna habilidades de longe de dois conjuntos no saco de pancadas.
  {
    id: "test_shooter",
    name: "Atirador de treino",
    body: "male",
    behavior: {
      kind: "shooter",
      target: "test_bag",
      rotation: ["ice_lance", "starfall", "piercing_bolt", "bolt_rain", "quick_shot"],
      pauseSeconds: 2,
    },
  },
  // Ferreiro ([JOGO-16]): parado na praça, invulnerável; perto dele melhora os itens com moedas.
  {
    id: "blacksmith",
    name: "Ferreiro",
    body: "male",
    look: { hand: null, head: null, chest: "knight_plate", feet: "knight_greaves" },
    behavior: { kind: "blacksmith" },
  },
  // Armazém ([JOGO-26]): o baú grande da praça (não é pessoa); perto dele guarda itens além da mochila.
  {
    id: "storage",
    name: "Armazém",
    body: "male",
    behavior: { kind: "storage" },
  },
  // Mercador ([JOGO-25]): a tenda cheia de ouro na praça; perto dele abre o Mercado entre jogadores.
  {
    id: "market",
    name: "Mercador",
    body: "male",
    behavior: { kind: "market" },
  },
  // Portal ([MUN-06]): no centro da praça; perto dele, a janela de teleporte leva aos destinos da zona (`teleports`).
  {
    id: "portal",
    name: "Portal",
    body: "male",
    behavior: { kind: "portal" },
  },
  // Bancada de alquimia ([CRIA-09]): estação parada na praça; perto dela se fazem as poções ([JOGO-34]).
  {
    id: "alchemy",
    name: "Alquimia",
    body: "male",
    behavior: { kind: "alchemy" },
  },
  // Loja premium ([JOGO-27]): o diamante gigante na praça; perto dele abre a Loja premium (que também abre pelo Menu).
  {
    id: "premium",
    name: "Loja premium",
    body: "male",
    behavior: { kind: "premium" },
  },
  // Brigão: parado, bate com o ataque da espada longa em quem chegar perto; tem vida e morre.
  {
    id: "test_brawler",
    name: "Brigão",
    body: "male",
    look: { hand: "knight_sword", head: "knight_helm", chest: "knight_plate", feet: "knight_greaves" },
    behavior: { kind: "brawler", weapon: "knight_sword" },
  },
];

/**
 * Jogadores fake de teste ([SOC-01]), parados perto do spawn, para testar Jogadores Próximos, Atributos, grupo e
 * amizade sem um segundo aparelho. **Fora do jogo desde 2026-11-14** (o usuário aprovou o teste e pediu para tirar):
 * nenhuma zona os usa; ficam aqui para os testes automáticos e para voltar com uma linha
 * (`fakePlayers: placeFakePlayers(ZONE_1_MAP)` na zona). Ligados, entram no lugar do cilindro com `(id)` no nome do
 * `spawn.blend`, se houver ("Fake Aceita (fake_accept)"), senão na posição padrão daqui.
 */
export const TEST_FAKE_PLAYERS: readonly FakePlayerConfig[] = [
  {
    id: "fake_accept",
    name: "Fake Aceita",
    x: 7,
    z: -2,
    body: "female",
    level: 3,
    look: { hand: "healer_tome", head: "healer_circlet", chest: "healer_robe", feet: "healer_sandals" },
    autoReply: "accept",
  },
  {
    id: "fake_reject",
    name: "Fake Recusa",
    x: 7,
    z: 2,
    body: "male",
    level: 5,
    look: { hand: "knight_sword", head: "knight_helm", chest: "knight_plate", feet: "knight_greaves" },
    autoReply: "reject",
  },
];

/** Os jogadores fake ({@link TEST_FAKE_PLAYERS}), cada um no lugar que o mapa [map] der para ele (ou no padrão). */
export function placeFakePlayers(map: ZoneMapData): FakePlayerConfig[] {
  return TEST_FAKE_PLAYERS.map((fake): FakePlayerConfig => {
    const placement = map.npcs.find((candidate) => candidate.id === fake.id);
    return placement === undefined ? fake : { ...fake, x: placement.x, z: placement.z };
  });
}

/**
 * Os NPCs de teste que o mapa [map] põe na zona, cada um no seu lugar. Ids de jogador fake ({@link TEST_FAKE_PLAYERS})
 * são pulados (entram por {@link placeFakePlayers}); qualquer outro id que não existe em {@link TEST_NPCS} → erro.
 */
export function placeTestNpcs(map: ZoneMapData): DummyConfig[] {
  const placements = map.npcs.filter((placement) => !TEST_FAKE_PLAYERS.some((fake) => fake.id === placement.id));
  return placements.map((placement): DummyConfig => {
    const npc = TEST_NPCS.find((candidate) => candidate.id === placement.id);
    if (npc === undefined) {
      throw new Error(`mapa: NPC ${placement.id} não existe em zones.ts (TEST_NPCS)`);
    }
    return { ...npc, x: placement.x, z: placement.z };
  });
}

/** O NPC `id` de {@link TEST_NPCS} no lugar (x, z). @throws se não existe. */
function npcAt(id: string, place: { readonly x: number; readonly z: number }): DummyConfig {
  const npc = TEST_NPCS.find((candidate) => candidate.id === id);
  if (npc === undefined) throw new Error(`zones.ts: NPC ${id} não existe em TEST_NPCS`);
  return { ...npc, x: place.x, z: place.z };
}

/** Destinos do portal do lobby ([MUN-06]): um por mapa, com a faixa de nível. */
const LOBBY_TELEPORTS: readonly TeleportDestination[] = [
  { zone: MAP_0_40_ZONE_ID, name: "Mapa 0-40", minLevel: 0, maxLevel: 40 },
];

/** Zonas que o servidor cria ao subir. O cliente entra no lobby; o portal leva aos mapas e de volta ([MUN-06]). */
export const ZONE_CONFIGS: readonly ZoneConfig[] = [
  {
    // Lobby: castelo com a praça redonda (mapa voxel [CRIA-11]). Sem PvP no lobby inteiro.
    id: LOBBY_ZONE_ID,
    halfSize: 20,
    wallRadius: LOBBY_WALL_RADIUS,
    maxPlayers: 100,
    // Nasce no encaixe do sul da praça (o círculo dourado com a estrela).
    spawnCenter: lobbySocket(0),
    spawnRadius: 1.5,
    pvp: false,
    // O lobby inteiro conta como "praça" (fila do Coliseu em qualquer lugar dele, [JOGO-28]).
    safeZoneHalf: LOBBY_WALL_RADIUS + 1,
    dummies: [
      npcAt("portal", { x: 0, z: 0 }),
      // Estações nos encaixes do norte (Mercador ao norte, Armazém a nordeste, Ferreiro a noroeste).
      npcAt("market", lobbySocket(180)),
      npcAt("storage", lobbySocket(120)),
      npcAt("blacksmith", lobbySocket(240)),
      // Encaixes do sul, dos lados de onde se nasce: Alquimia a sudeste, Loja premium a sudoeste.
      npcAt("alchemy", lobbySocket(60)),
      npcAt("premium", lobbySocket(300)),
      // Treino no gramado do sudeste: boneco, saco de pancadas e o atirador que bate nele (~6 m).
      npcAt("dummy_2", lobbySocket(30, 14)),
      npcAt("test_bag", lobbySocket(55, 14)),
      npcAt("test_shooter", lobbySocket(80, 14)),
    ],
    teleports: LOBBY_TELEPORTS,
  },
  {
    // Mapa do nível 0 ao 40 (mapa voxel [CRIA-10]): praça sem NPCs com o portal de volta no centro.
    id: MAP_0_40_ZONE_ID,
    halfSize: ZONE_HALF_SIZE,
    maxPlayers: 50,
    // Nasce na frente do portal (ao sul dele), em cima da praça.
    spawnCenter: { x: 0, z: 5 },
    spawnRadius: 2,
    // PvP ligado no mapa ([JOGO-22]), menos em cima das pedras da praça (20 × 20 m).
    pvp: true,
    safeZoneHalf: SAFE_ZONE_HALF,
    // Portal de volta e os zumbis ([JOGO-13]) onde estão no mapa do Blender ([ART-10]).
    dummies: [npcAt("portal", { x: 0, z: 0 }), ...MAP_0_40.monsters.map(zombie)],
    // Baús dos acampamentos ([JOGO-19]): cada um com os monstros da subcoleção dele no Blender.
    camps: campsOf(MAP_0_40),
    teleports: [{ zone: LOBBY_ZONE_ID, name: "Lobby" }],
    // Areia na praia a sudeste da praça e cogumelos pelo mapa ([JOGO-34]).
    gatherNodes: map040GatherNodes(),
    // Sem jogadores fake (tirados em 2026-11-14, [SOC-01]); para voltar: fakePlayers: placeFakePlayers(MAP_0_40).
  },
];
