import type { CampConfig, DummyConfig, FakePlayerConfig, ZoneConfig } from "./Zone.js";
import { CASTLE_CHEST, CASTLE_FLAG, knightSpawns } from "../castles/castleLayout.js";
import { WORLD_GATHER_ITEMS, WORLD_GATHER_PER_ITEM, WORLD_GATHER_RESPAWN_SECONDS } from "./gathering.js";
import {
  CAMP_BONUS,
  CASTLE_HALF,
  LOBBY_WALL_RADIUS,
  LOBBY_ZONE_ID,
  MAP_HALF,
  WORLD_MAPS,
  campWallsOf,
  LOBBY_WALLS,
  gatherBlockers,
  lobbyExits,
  mapExits,
  mapLayout,
  type MapLayout,
  type MonsterLayout,
  type WorldMap,
} from "./world.js";

export { LOBBY_WALL_RADIUS, LOBBY_ZONE_ID } from "./world.js";

/**
 * Lobby ([MUN-06], mapa voxel [CRIA-11]): raio dos encaixes redondos da praça (as estações ficam neles).
 * ATENÇÃO: = jobs/lobby-voxel no mmo-create.
 */
const LOBBY_SOCKET_RADIUS = 6.8;

/** Ponto do encaixe no ângulo `degrees` (0 = sul/+Z, 90 = leste/+X, 180 = norte), em metros, arredondado a cm. */
function lobbySocket(degrees: number, radius: number = LOBBY_SOCKET_RADIUS): { readonly x: number; readonly z: number } {
  const angle: number = (degrees * Math.PI) / 180;
  return { x: Math.round(Math.sin(angle) * radius * 100) / 100, z: Math.round(Math.cos(angle) * radius * 100) / 100 };
}

/**
 * Vida (no nível 0, antes da vantagem de +20% do monstro), velocidade (m/s) e tempo para reaparecer (s) dos monstros.
 * Vida e dano acertados pelos alvos do balanceamento ([JOGO-31], `test/balance.test.ts`): 1 monstro do seu nível
 * morre em ~8–12 s e mata em ~10–15 s. > mudança (2026-11-29): eram 150 / 100 de vida e dano × 0,5 provisório.
 */
export const ZOMBIE_FIGHTER_HP = 100;
export const ZOMBIE_SHOOTER_HP = 70;
/** Velocidade (m/s) do monstro: abaixo dos 5 do jogador (dá para fugir), mas alcança quem anda distraído ([JOGO-32]). */
const ZOMBIE_SPEED = 4.5;
/** Segundos até um monstro **solto** voltar depois de morrer (o de acampamento volta com o acampamento, [JOGO-19]). */
export const WANDERER_RESPAWN_SECONDS = 30;
/** Dano dos monstros (× o dano dos golpes deles em `MONSTER_ABILITIES`): força cheia desde o balanceamento. */
export const ZOMBIE_DAMAGE_MULTIPLIER = 1;
/**
 * Chefe ([JOGO-18]): versão grande do monstro do mapa. Vida × {@link BOSS_HP_MULTIPLIER} da do corpo a corpo, dano ×
 * {@link BOSS_DAMAGE_MULTIPLIER}, XP e moedas × {@link BOSS_REWARD_MULTIPLIER}, demora {@link BOSS_RESPAWN_SECONDS} s
 * para voltar (com o acampamento grande) e anda um pouco mais devagar. Pensado para grupo.
 */
export const BOSS_HP_MULTIPLIER = 8;
export const BOSS_DAMAGE_MULTIPLIER = 1.5;
const BOSS_REWARD_MULTIPLIER = 10;
const BOSS_RESPAWN_SECONDS = 120;
const BOSS_SPEED = 4;
/** Tamanho do corpo do chefe (vezes o normal). */
export const BOSS_SCALE = 2;
/** Percepção / desistência (m de casa) por tipo: acampamento, solto, chefe ([JOGO-32]). */
const CAMP_SENSES = { perception: 7, reset: 22 } as const;
const WANDERER_SENSES = { perception: 6, reset: 18 } as const;
const BOSS_SENSES = { perception: 9, reset: 26 } as const;

/**
 * Monstro [spawn] do mapa [map] ([JOGO-18], [JOGO-35]): a variação corpo a corpo ou à distância do monstro do mapa,
 * ou o chefe (versão grande). Acampamento médio/grande dá o bônus de força e de recompensa ({@link CAMP_BONUS}). Vida,
 * dano e XP crescem com o nível ([JOGO-12]).
 */
export function monsterOf(map: WorldMap, spawn: MonsterLayout): DummyConfig {
  const theme = map.monster;
  const melee: boolean = spawn.role === "melee";
  const boss: boolean = spawn.boss;
  const bonus = spawn.campSize === null || boss ? CAMP_BONUS.small : CAMP_BONUS[spawn.campSize];
  const baseHp: number = melee ? ZOMBIE_FIGHTER_HP : ZOMBIE_SHOOTER_HP;
  const senses = boss ? BOSS_SENSES : spawn.camp === "" ? WANDERER_SENSES : CAMP_SENSES;
  return {
    id: spawn.id,
    name: boss ? map.bossName : melee ? theme.meleeName : theme.rangedName,
    kind: `${map.id}_${boss ? "boss" : melee ? "melee" : "ranged"}`,
    x: spawn.x,
    z: spawn.z,
    level: spawn.level,
    maxHp: Math.round((boss ? baseHp * BOSS_HP_MULTIPLIER : baseHp) * bonus.strength),
    respawnSeconds: boss ? BOSS_RESPAWN_SECONDS : WANDERER_RESPAWN_SECONDS,
    damageMultiplier: (boss ? BOSS_DAMAGE_MULTIPLIER : ZOMBIE_DAMAGE_MULTIPLIER) * bonus.strength,
    scale: boss ? BOSS_SCALE : 1,
    boss,
    rewardMultiplier: (boss ? BOSS_REWARD_MULTIPLIER : 1) * bonus.reward,
    // Monstro não segura arma: bate com os golpes dele (MONSTER_ABILITIES).
    body: theme.body,
    look: { hand: null, head: null, chest: null, feet: null },
    behavior: {
      kind: "zombie",
      role: boss ? "boss" : melee ? "melee" : "ranged",
      attack: boss ? "boss_smash" : melee ? theme.meleeAttack : theme.rangedAttack,
      ability: boss ? theme.bossAbility : melee ? theme.meleeAbility : theme.rangedAbility,
      aggroRadius: senses.perception,
      leashRadius: senses.reset,
      speed: boss ? BOSS_SPEED : ZOMBIE_SPEED,
    },
  };
}

/** Vida (nível 0) do cavaleiro comum do castelo ([JOGO-29], provisório): o dobro da inicial (150) para 1 jogador não dar conta e 3 levarem alguns minutos. */
const KNIGHT_HP = 300;
/** Vida do boss do castelo = a do cavaleiro × este fator (provisório). */
const KNIGHT_BOSS_HP_FACTOR = 8;
/** Multiplicador do dano do cavaleiro comum do castelo (zumbi é 1; provisório). */
const KNIGHT_DAMAGE_MULTIPLIER = 1.5;
/** Multiplicador do dano do boss do castelo (o boss de mapa é 1,5; provisório). */
const KNIGHT_BOSS_DAMAGE_MULTIPLIER = 2;
/** Tamanho do corpo do boss do castelo (vezes o normal, provisório). */
const KNIGHT_BOSS_SCALE = 1.4;
/** Percepção / desistência (m de casa) dos cavaleiros: ficam no andar deles, só descem se perseguirem de perto. */
const KNIGHT_SENSES = { perception: 8, reset: 16 } as const;
/** Conjunto Cavaleiro que eles vestem (itens de `items/catalog.ts`, [JOGO-09]). */
const KNIGHT_LOOK = { hand: "knight_sword", head: "knight_helm", chest: "knight_plate", feet: "knight_greaves" } as const;

/**
 * Cavaleiros e boss do castelo do mapa [map] ([JOGO-29]): um `DummyConfig` de zumbi (anda e ataca só jogadores) com
 * corpo humano e o conjunto Cavaleiro. Ids `knight_<mapa>_<n>`, kind `knight`/`knight_boss` (nome no cliente por
 * `npc.<kind>.name`). Nunca renascem sozinhos (`respawnSeconds` infinito): quem os revive é o castelo (captura ou 5 min).
 */
export function knightDummies(map: WorldMap): DummyConfig[] {
  return knightSpawns(map).map((spawn, index: number): DummyConfig => ({
    id: `knight_${map.id}_${index}`,
    name: spawn.boss ? "Capitão do castelo" : "Cavaleiro",
    kind: spawn.boss ? "knight_boss" : "knight",
    x: spawn.x,
    z: spawn.z,
    level: spawn.level,
    maxHp: spawn.boss ? KNIGHT_HP * KNIGHT_BOSS_HP_FACTOR : KNIGHT_HP,
    respawnSeconds: Number.POSITIVE_INFINITY,
    damageMultiplier: spawn.boss ? KNIGHT_BOSS_DAMAGE_MULTIPLIER : KNIGHT_DAMAGE_MULTIPLIER,
    scale: spawn.boss ? KNIGHT_BOSS_SCALE : 1,
    boss: spawn.boss,
    rewardMultiplier: spawn.boss ? BOSS_REWARD_MULTIPLIER : 1.5,
    body: "male",
    look: KNIGHT_LOOK,
    behavior: {
      kind: "zombie",
      role: spawn.boss ? "boss" : "melee",
      attack: spawn.boss ? "boss_smash" : "zombie_punch",
      ability: "zombie_bash",
      aggroRadius: KNIGHT_SENSES.perception,
      leashRadius: KNIGHT_SENSES.reset,
      speed: spawn.boss ? BOSS_SPEED : ZOMBIE_SPEED,
    },
  }));
}

/** Acampamentos do mapa para a zona: tamanho, onde fica o baú e os ids dos monstros de cada um ([JOGO-19]). */
export function campsOf(layout: MapLayout): CampConfig[] {
  return layout.camps.map((camp) => ({
    id: camp.id,
    x: camp.x,
    z: camp.z,
    size: camp.size,
    monsterIds: layout.monsters.filter((monster) => monster.camp === camp.id).map((monster) => monster.id),
  }));
}

/** Onde fica um NPC de teste (id do NPC; posição no chão, m). */
export interface NpcPlacement {
  readonly id: string;
  readonly x: number;
  readonly z: number;
}

/**
 * Bonecos de treino, estações e NPCs de teste que existem ([JOGO-05], [JOGO-11]), sem lugar: cada zona põe os que usa
 * ({@link npcAt}, {@link placeTestNpcs}).
 */
export const TEST_NPCS: readonly Omit<DummyConfig, "x" | "z">[] = [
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
  { id: "storage", name: "Armazém", body: "male", behavior: { kind: "storage" } },
  // Mercador ([JOGO-25]): a tenda cheia de ouro na praça; perto dele abre o Mercado entre jogadores.
  { id: "market", name: "Mercador", body: "male", behavior: { kind: "market" } },
  // Estande do Coliseu ([MUN-06], [JOGO-28]): perto dele abre a janela do Coliseu (a mesma do Menu).
  { id: "colosseum", name: "Coliseu", body: "male", behavior: { kind: "colosseum" } },
  // Bancada de alquimia ([CRIA-09]): estação parada na praça; perto dela se fazem as poções ([JOGO-34]).
  { id: "alchemy", name: "Alquimia", body: "male", behavior: { kind: "alchemy" } },
  // Loja premium ([JOGO-27]): o diamante gigante na praça; perto dele abre a Loja premium (que também abre pelo Menu).
  { id: "premium", name: "Loja premium", body: "male", behavior: { kind: "premium" } },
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
 * Jogadores fake de teste ([SOC-01]), para testar Jogadores Próximos, Atributos, grupo e amizade sem um segundo
 * aparelho. **Fora do jogo desde 2026-11-14** (o usuário aprovou o teste e pediu para tirar): nenhuma zona os usa;
 * ficam aqui para os testes automáticos e para voltar com uma linha (`fakePlayers: placeFakePlayers([...])` na zona).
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

/** Os jogadores fake ({@link TEST_FAKE_PLAYERS}), cada um no lugar que [placements] der para ele (ou no padrão). */
export function placeFakePlayers(placements: readonly NpcPlacement[]): FakePlayerConfig[] {
  return TEST_FAKE_PLAYERS.map((fake): FakePlayerConfig => {
    const placement = placements.find((candidate) => candidate.id === fake.id);
    return placement === undefined ? fake : { ...fake, x: placement.x, z: placement.z };
  });
}

/**
 * Os NPCs de teste de [placements], cada um no seu lugar. Ids de jogador fake ({@link TEST_FAKE_PLAYERS}) são pulados
 * (entram por {@link placeFakePlayers}); qualquer outro id que não existe em {@link TEST_NPCS} → erro.
 */
export function placeTestNpcs(placements: readonly NpcPlacement[]): DummyConfig[] {
  return placements
    .filter((placement) => !TEST_FAKE_PLAYERS.some((fake) => fake.id === placement.id))
    .map((placement): DummyConfig => npcAt(placement.id, placement));
}

/** O NPC `id` de {@link TEST_NPCS} no lugar (x, z). @throws se não existe. */
function npcAt(id: string, place: { readonly x: number; readonly z: number }): DummyConfig {
  const npc = TEST_NPCS.find((candidate) => candidate.id === id);
  if (npc === undefined) throw new Error(`zones.ts: NPC ${id} não existe em TEST_NPCS`);
  return { ...npc, x: place.x, z: place.z };
}

/** Zona do mapa [map] da grade ([MUN-07]): monstros, acampamentos, arcos, areia e cogumelos. Morreu → lobby. */
function mapZone(map: WorldMap): ZoneConfig {
  const layout: MapLayout = mapLayout(map);
  return {
    id: map.id,
    halfSize: MAP_HALF,
    // Sem limite por agora (decide no teste de carga, item 26 da fila).
    maxPlayers: 1000,
    // Ninguém nasce no mapa: entra pelos arcos (lugar de chegada de cada um). Só reconexão sem posição usa isto.
    spawnRadius: 2,
    // PvP no mapa inteiro, sem área segura ([JOGO-22]).
    pvp: true,
    dummies: [...layout.monsters.map((spawn) => monsterOf(map, spawn)), ...knightDummies(map)],
    castle: { flag: CASTLE_FLAG, chest: CASTLE_CHEST, knightIds: knightDummies(map).map((knight) => knight.id) },
    camps: campsOf(layout),
    campWalls: campWallsOf(layout, map.id),
    exits: mapExits(map),
    respawnZone: LOBBY_ZONE_ID,
    gather: {
      items: WORLD_GATHER_ITEMS,
      perItem: WORLD_GATHER_PER_ITEM,
      respawnSeconds: WORLD_GATHER_RESPAWN_SECONDS,
      half: MAP_HALF - 5,
      clearSquareHalf: CASTLE_HALF + 2,
      blockers: gatherBlockers(map),
    },
  };
}

/** Zonas que o servidor cria ao subir: o lobby e os mapas abertos da grade ([MUN-06], [MUN-07]). */
export const ZONE_CONFIGS: readonly ZoneConfig[] = [
  {
    // Lobby: castelo com a praça redonda (mapa voxel [CRIA-11]). Sem PvP no lobby inteiro.
    id: LOBBY_ZONE_ID,
    halfSize: 20,
    wallRadius: LOBBY_WALL_RADIUS,
    // Estações, pilares, árvores, bancos e estandartes bloqueiam ([CRIA-11]).
    campWalls: LOBBY_WALLS,
    maxPlayers: 100,
    // Nasce no centro da praça (o círculo dourado com a estrela).
    spawnCenter: { x: 0, z: 0 },
    spawnRadius: 1.5,
    pvp: false,
    // O lobby inteiro conta como "praça" (fila do Coliseu só aqui, [JOGO-28]).
    safeZoneHalf: LOBBY_WALL_RADIUS + 1,
    dummies: [
      // Estações nos encaixes do norte (Mercador ao norte, Armazém a nordeste, Ferreiro a noroeste).
      npcAt("market", lobbySocket(180)),
      npcAt("storage", lobbySocket(120)),
      npcAt("blacksmith", lobbySocket(240)),
      // Encaixes do sul: Coliseu no meio, Alquimia a sudeste, Loja premium a sudoeste.
      npcAt("colosseum", lobbySocket(0)),
      npcAt("alchemy", lobbySocket(60)),
      npcAt("premium", lobbySocket(300)),
      // Treino no gramado do sudeste (entre os portões sul e leste): boneco, saco de pancadas e o atirador (~4 m).
      npcAt("dummy_2", lobbySocket(25, 13.5)),
      npcAt("test_bag", lobbySocket(42, 13.5)),
      npcAt("test_shooter", lobbySocket(60, 13.5)),
    ],
    // Um portão em cada lado do muro leva ao mapa daquele lado.
    exits: lobbyExits(),
  },
  ...WORLD_MAPS.filter((map) => map.open).map(mapZone),
];
