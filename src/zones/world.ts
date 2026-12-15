/**
 * Mundo em grade 3x3 em volta do lobby (mmo-docs [MUN-07], plano `mmo-docs/plans/plan-2/spec.md`).
 *
 * O lobby fica no meio; os 4 **lados** (perto, nível 0-20) ligam no lobby e nos 2 cantos vizinhos; os 4 **cantos**
 * (longe, nível 20-40) só ligam nos lados. Cada mapa tem 150 × 150 m ({@link MAP_HALF}), o próprio monstro, 8
 * acampamentos (4 pequenos, 3 médios, 1 grande com o chefe), monstros soltos e um quadrado vazio de 40 × 40 m no centro
 * (o futuro castelo, {@link CASTLE_HALF}). Passa-se de um mapa para o outro andando até o arco na borda.
 *
 * Este módulo só descreve o mundo (dados puros e contas): quem transforma isto em zonas é `zones.ts`.
 *
 * Coordenadas do jogo em metros: +X = leste, +Z = sul (perto da câmera), −Z = norte.
 *
 * ATENÇÃO: os mapas voxel (mmo-create, jobs `mapa-<id>-voxel`), a lista de zonas do cliente
 * (mmo-client/scripts/world/zone_catalog.gd) e o `<id>_info.json` de cada mapa saem destes dados por
 * `npm run world:export` (scripts/exportWorld.ts): mudou um acampamento ou um arco → rodar de novo.
 */

import type { ExitView, MonsterBodyType } from "../net/protocol.js";
import { CASTLE_HALF as CASTLE_LAYOUT_HALF, castleBoxes } from "../castles/castleLayout.js";
import type { CampWalls, WallPost, WallRing } from "../sim/movement.js";

/** Metade do lado de cada mapa da grade (m): área andável de 150 × 150 m. */
export const MAP_HALF = 75;
/** Metade do lado do quadrado central de cada mapa (m): onde fica o castelo das guildas ([JOGO-29]). Definido em `castles/castleLayout.ts`. */
export const CASTLE_HALF: number = CASTLE_LAYOUT_HALF;
/**
 * Distância (m) do meio da borda até o arco que leva a um canto: os arcos dos cantos ficam na ponta **mais forte** do
 * lado (longe do lobby), para o novato não cair num mapa 25+ sem querer. A borda com o lobby tem o arco no meio.
 */
export const CORNER_ARCH_OFFSET = 55;
/** Meia largura (m) da passagem de um arco: dentro dela, encostar na borda leva ao mapa vizinho. */
export const ARCH_HALF_WIDTH = 2.5;
/** Profundidade (m) da faixa da borda que conta como "entrou no arco" (a posição é limitada a ±{@link MAP_HALF}). */
export const ARCH_DEPTH = 1;
/** Distância (m) da borda onde se chega no mapa vizinho, na frente do arco de volta (fora da faixa do arco). */
export const ARRIVAL_INSET = 5;

/** Ids das zonas do mundo. ATENÇÃO: = ZoneCatalog em mmo-client/scripts/world/zone_catalog.gd. */
export const LOBBY_ZONE_ID = "lobby";

/** Tamanho de um acampamento ([JOGO-18]): quanto maior, mais monstros, mais fortes e melhor o baú ([JOGO-19]). */
export type CampSize = "small" | "medium" | "large";

/**
 * Monstros por tamanho de acampamento (corpo a corpo + à distância). O grande ganha também o chefe do mapa.
 */
export const CAMP_MONSTERS: Readonly<Record<CampSize, { readonly melee: number; readonly ranged: number }>> = {
  small: { melee: 3, ranged: 1 },
  medium: { melee: 5, ranged: 3 },
  large: { melee: 10, ranged: 5 },
};

/**
 * Bônus do tamanho do acampamento sobre o pequeno do mesmo nível ([JOGO-18]): vida e dano dos monstros ×
 * `strength`, XP e moedas de cada monstro × `reward`. O baú melhora à parte (`src/items/loot.ts`).
 * Números provisórios ([JOGO-31]).
 */
export const CAMP_BONUS: Readonly<Record<CampSize, { readonly strength: number; readonly reward: number }>> = {
  small: { strength: 1, reward: 1 },
  medium: { strength: 1.25, reward: 1.5 },
  large: { strength: 1.5, reward: 2 },
};

/** Raio (m) do chão de terra de um acampamento (o mapa voxel desenha igual). */
export const CAMP_RADIUS: Readonly<Record<CampSize, number>> = { small: 7.5, medium: 11, large: 13.5 };

/**
 * O monstro de um mapa ([JOGO-35]): nomes das duas variações (corpo a corpo e à distância), o corpo que o cliente
 * desenha e os golpes de cada uma (ids em `MONSTER_ABILITIES`, `src/items/catalog.ts`).
 */
export interface MonsterTheme {
  readonly meleeName: string;
  readonly rangedName: string;
  /** Corpo (modelo) que o cliente desenha ([JOGO-35]). ATENÇÃO: um de MONSTER_BODY_TYPES (src/net/protocol.ts). */
  readonly body: MonsterBodyType;
  readonly meleeAttack: string;
  readonly meleeAbility: string;
  readonly rangedAttack: string;
  readonly rangedAbility: string;
  /** Golpe especial do chefe do mapa ([JOGO-36]), id em `MONSTER_ABILITIES`; o ataque simples dele é o Murro gigante. */
  readonly bossAbility: string;
}

/** Um mapa da grade. */
export interface WorldMap {
  /** Id da zona (o cliente recebe no `welcome`). */
  readonly id: string;
  /** Nome à vista (aviso de chegada, placa do arco, mapa do Menu). */
  readonly name: string;
  readonly minLevel: number;
  readonly maxLevel: number;
  /** Lugar na grade: −1, 0 ou 1 em X (oeste → leste) e em Z (norte → sul); o lobby é (0, 0). */
  readonly gridX: -1 | 0 | 1;
  readonly gridZ: -1 | 0 | 1;
  /** Existe nesta etapa? `false` = os arcos que levam a ele aparecem fechados ("Em breve"). */
  readonly open: boolean;
  /** Nome do chefe (versão grande do monstro do mapa). */
  readonly bossName: string;
  readonly monster: MonsterTheme;
}

/**
 * Monstro de um mapa: o modelo próprio dele ([JOGO-35], `body`) com os golpes do zumbi (soco/cuspe; o dono achou
 * bom assim, 2026-12-09) e o golpe especial do chefe ([JOGO-36], `bossAbility`).
 */
function zombieTheme(meleeName: string, rangedName: string, body: MonsterBodyType, bossAbility: string): MonsterTheme {
  return {
    meleeName,
    rangedName,
    body,
    bossAbility,
    meleeAttack: "zombie_punch",
    meleeAbility: "zombie_bash",
    rangedAttack: "zombie_spit",
    rangedAbility: "acid_glob",
  };
}

/**
 * Os 8 mapas da grade ([MUN-07]). Lados perto do lobby (0-20), cantos longe (20-40); o Trono (fim de jogo) fica no
 * canto oposto ao da Campina. Cada mapa é **um bioma só**, sem divisão no meio (pedido do dono, 2026-12-09).
 */
export const WORLD_MAPS: readonly WorldMap[] = [
  { id: "campina", name: "Campina dos Novatos", minLevel: 0, maxLevel: 5, gridX: 0, gridZ: 1, open: true, bossName: "Lavrador Parrudo", monster: zombieTheme("Zumbi camponês", "Camponês cuspidor", "peasant_zombie", "farmer_hoe") },
  { id: "bosque", name: "Bosque dos Gemidos", minLevel: 5, maxLevel: 10, gridX: 1, gridZ: 0, open: true, bossName: "Rei dos Ossos", monster: zombieTheme("Esqueleto", "Esqueleto arqueiro", "skeleton", "bone_rain") },
  { id: "vala", name: "Vala dos Esquecidos", minLevel: 10, maxLevel: 15, gridX: 0, gridZ: -1, open: true, bossName: "Lamento da Vala", monster: zombieTheme("Fantasma", "Espectro", "ghost", "wail_scream") },
  { id: "charco", name: "Charco Podre", minLevel: 15, maxLevel: 20, gridX: -1, gridZ: 0, open: true, bossName: "Gosmento", monster: zombieTheme("Zumbi do pântano", "Cuspidor do pântano", "swamp_zombie", "slime_wave") },
  { id: "ruinas", name: "Ruínas Caídas", minLevel: 20, maxLevel: 25, gridX: 1, gridZ: 1, open: true, bossName: "Colosso das Ruínas", monster: zombieTheme("Golem de pedra", "Golem atirador", "stone_golem", "boulder_throw") },
  { id: "cemiterio", name: "Cemitério Antigo", minLevel: 25, maxLevel: 30, gridX: -1, gridZ: 1, open: true, bossName: "Coveiro-Mor", monster: zombieTheme("Coveiro morto-vivo", "Coveiro lançador", "gravedigger", "shovel_spin") },
  { id: "forte", name: "Forte Sangrento", minLevel: 30, maxLevel: 35, gridX: 1, gridZ: -1, open: true, bossName: "Comandante Sangrento", monster: zombieTheme("Cavaleiro sangrento", "Besteiro sangrento", "blood_knight", "blood_thrust") },
  { id: "trono", name: "Trono do Rei Zumbi", minLevel: 35, maxLevel: 40, gridX: -1, gridZ: -1, open: true, bossName: "Rei Zumbi", monster: zombieTheme("Guarda real zumbi", "Arauto real zumbi", "royal_guard", "king_wrath") },
];

/** O mapa `id`, ou `undefined`. */
export function worldMap(id: string): WorldMap | undefined {
  return WORLD_MAPS.find((map) => map.id === id);
}

/** O mapa na casa (gridX, gridZ) da grade, ou `undefined` (o lobby e fora da grade). */
export function mapAt(gridX: number, gridZ: number): WorldMap | undefined {
  return WORLD_MAPS.find((map) => map.gridX === gridX && map.gridZ === gridZ);
}

/** `true` se o mapa é um lado (encosta no lobby); `false` = canto. */
export function isSideMap(map: WorldMap): boolean {
  return map.gridX === 0 || map.gridZ === 0;
}

// --- Arcos (saídas) ---

/** Retângulo no chão (m): dentro dele, o jogador entra no arco. */
export interface Rect {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * Uma saída da zona: o arco na borda (no lobby, o portão na muralha) que leva à zona `to`. Encostar em `trigger` leva
 * para lá, chegando em `arrival` (na frente do arco de volta, virado para dentro). `closed` = o mapa de destino ainda não
 * existe: o arco aparece fechado ("Em breve") e não passa.
 */
export interface ZoneExit {
  /** Zona de destino. */
  readonly to: string;
  /** Nome e níveis do destino (placa do arco). O lobby não tem nível (0 e 0). */
  readonly name: string;
  readonly minLevel: number;
  readonly maxLevel: number;
  /** Meio do arco no chão (m) e para onde ele leva (direção para fora: 0 = sul/+Z, 90 = leste, 180 = norte, 270 = oeste). */
  readonly x: number;
  readonly z: number;
  readonly facing: 0 | 90 | 180 | 270;
  readonly trigger: Rect;
  /** Onde se chega na zona de destino (m) e para onde se olha (rad, convenção da simulação). */
  readonly arrival: { readonly x: number; readonly z: number; readonly rotY: number };
  readonly closed: boolean;
}

/** Direção unitária (x, z) de um `facing` (graus): 0 = +Z (sul), 90 = +X (leste), 180 = −Z, 270 = −X. */
function facingVector(facing: 0 | 90 | 180 | 270): { readonly x: number; readonly z: number } {
  switch (facing) {
    case 0:
      return { x: 0, z: 1 };
    case 90:
      return { x: 1, z: 0 };
    case 180:
      return { x: 0, z: -1 };
    case 270:
      return { x: -1, z: 0 };
  }
}

/** `facing` da direção (dx, dz) da grade (um dos dois é 0). */
function facingOf(dx: number, dz: number): 0 | 90 | 180 | 270 {
  if (dz > 0) return 0;
  if (dx > 0) return 90;
  if (dz < 0) return 180;
  return 270;
}

/** Ângulo da simulação (rad) de quem olha na direção (dx, dz): rotY = atan2(−dx, −dz) (`src/sim/movement.ts`). */
function rotYOf(dx: number, dz: number): number {
  return Math.round(Math.atan2(-dx, -dz) * 1000) / 1000;
}

/**
 * Lugar do arco na borda `facing` de uma zona de meia largura `half` (m), deslocado `offset` m ao longo da borda
 * (positivo = +X numa borda norte/sul, +Z numa borda leste/oeste).
 */
function archPoint(facing: 0 | 90 | 180 | 270, half: number, offset: number): { readonly x: number; readonly z: number } {
  const out = facingVector(facing);
  return out.x === 0 ? { x: offset, z: out.z * half } : { x: out.x * half, z: offset };
}

/** Faixa de {@link ARCH_DEPTH} m junto da borda, com {@link ARCH_HALF_WIDTH} m para cada lado do arco. */
function archTrigger(facing: 0 | 90 | 180 | 270, half: number, offset: number): Rect {
  const out = facingVector(facing);
  if (out.x === 0) {
    const edge: number = out.z * half;
    return { minX: offset - ARCH_HALF_WIDTH, maxX: offset + ARCH_HALF_WIDTH, minZ: Math.min(edge, edge - out.z * ARCH_DEPTH), maxZ: Math.max(edge, edge - out.z * ARCH_DEPTH) };
  }
  const edge: number = out.x * half;
  return { minX: Math.min(edge, edge - out.x * ARCH_DEPTH), maxX: Math.max(edge, edge - out.x * ARCH_DEPTH), minZ: offset - ARCH_HALF_WIDTH, maxZ: offset + ARCH_HALF_WIDTH };
}

/**
 * Raio (m) do muro redondo do lobby ([MUN-06]) e onde ficam os 4 portões: no muro, no meio de cada lado.
 * ATENÇÃO: = jobs/lobby-voxel no mmo-create.
 */
export const LOBBY_WALL_RADIUS = 16.5;
/** Distância (m) do centro do lobby onde se chega vindo de um mapa: na frente do portão, no anel de grama. */
export const LOBBY_ARRIVAL_RADIUS = 13;
/** Faixa (m) junto do muro do lobby que conta como "entrou no portão" (o muro prende a ~{@link LOBBY_WALL_RADIUS}). */
const LOBBY_GATE_DEPTH = 1.6;

/**
 * Deslocamento (m) do arco ao longo da borda compartilhada por duas casas vizinhas da grade: no meio se a borda encosta
 * no lobby (linha/coluna 0), senão {@link CORNER_ARCH_OFFSET} para o lado de fora.
 */
function sharedOffset(fromX: number, fromZ: number, dz: number): number {
  // Borda norte/sul (dz ≠ 0): o arco anda em X, para o lado da coluna; borda leste/oeste: anda em Z, para o da linha.
  return dz !== 0 ? Math.sign(fromX) * CORNER_ARCH_OFFSET : Math.sign(fromZ) * CORNER_ARCH_OFFSET;
}

/** Saídas do lobby: um portão no muro para cada lado (norte, sul, leste, oeste). */
export function lobbyExits(): ZoneExit[] {
  const exits: ZoneExit[] = [];
  for (const [dx, dz] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
    const target: WorldMap | undefined = mapAt(dx, dz);
    if (target === undefined) continue;
    const facing = facingOf(dx, dz);
    const point = archPoint(facing, LOBBY_WALL_RADIUS, 0);
    const out = facingVector(facing);
    // Faixa junto do muro, na largura do portão.
    const inner: number = LOBBY_WALL_RADIUS - LOBBY_GATE_DEPTH;
    const trigger: Rect =
      out.x === 0
        ? { minX: -ARCH_HALF_WIDTH, maxX: ARCH_HALF_WIDTH, minZ: out.z > 0 ? inner : -LOBBY_WALL_RADIUS - 1, maxZ: out.z > 0 ? LOBBY_WALL_RADIUS + 1 : -inner }
        : { minX: out.x > 0 ? inner : -LOBBY_WALL_RADIUS - 1, maxX: out.x > 0 ? LOBBY_WALL_RADIUS + 1 : -inner, minZ: -ARCH_HALF_WIDTH, maxZ: ARCH_HALF_WIDTH };
    // Chega no mapa pela borda virada para o lobby (a oposta), na frente do arco de volta, olhando para fora do lobby.
    const back = facingVector(facingOf(-dx, -dz));
    const arrivalPoint = archPoint(facingOf(-dx, -dz), MAP_HALF - ARRIVAL_INSET, 0);
    exits.push({
      to: target.id,
      name: target.name,
      minLevel: target.minLevel,
      maxLevel: target.maxLevel,
      x: point.x,
      z: point.z,
      facing,
      trigger,
      arrival: { x: arrivalPoint.x, z: arrivalPoint.z, rotY: rotYOf(-back.x, -back.z) },
      closed: !target.open,
    });
  }
  return exits;
}

/**
 * Saídas do mapa `map`: para cada vizinho na grade (lobby ou mapa), um arco na borda compartilhada. Lado: lobby no meio
 * da borda de dentro e os 2 cantos na ponta de fora das bordas laterais. Canto: os 2 lados vizinhos (nunca o lobby).
 */
export function mapExits(map: WorldMap): ZoneExit[] {
  const exits: ZoneExit[] = [];
  for (const [dx, dz] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
    const nx: number = map.gridX + dx;
    const nz: number = map.gridZ + dz;
    if (Math.abs(nx) > 1 || Math.abs(nz) > 1) continue;
    const toLobby: boolean = nx === 0 && nz === 0;
    const target: WorldMap | undefined = toLobby ? undefined : mapAt(nx, nz);
    if (!toLobby && target === undefined) continue;
    const facing = facingOf(dx, dz);
    const offset: number = sharedOffset(map.gridX, map.gridZ, dz);
    const point = archPoint(facing, MAP_HALF, offset);
    let arrival: { readonly x: number; readonly z: number; readonly rotY: number };
    if (toLobby) {
      // No lobby: na frente do portão do lado de onde veio, olhando para o centro.
      const gate = facingVector(facingOf(-dx, -dz));
      arrival = { x: gate.x * LOBBY_ARRIVAL_RADIUS, z: gate.z * LOBBY_ARRIVAL_RADIUS, rotY: rotYOf(-gate.x, -gate.z) };
    } else {
      // No vizinho: pela borda oposta, no mesmo deslocamento (a borda é a mesma), olhando para dentro dele.
      const back = facingOf(-dx, -dz);
      const arrivalPoint = archPoint(back, MAP_HALF - ARRIVAL_INSET, offset);
      arrival = { x: arrivalPoint.x, z: arrivalPoint.z, rotY: rotYOf(dx, dz) };
    }
    exits.push({
      to: toLobby ? LOBBY_ZONE_ID : (target?.id ?? ""),
      name: toLobby ? "Lobby" : (target?.name ?? ""),
      minLevel: target?.minLevel ?? 0,
      maxLevel: target?.maxLevel ?? 0,
      x: point.x,
      z: point.z,
      facing,
      trigger: archTrigger(facing, MAP_HALF, offset),
      arrival,
      closed: target !== undefined && !target.open,
    });
  }
  return exits;
}

/** `true` se o ponto (x, z) está dentro do retângulo `rect` (bordas incluídas). */
export function inRect(rect: Rect, x: number, z: number): boolean {
  return x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;
}

// --- Acampamentos e monstros ---

/** Um acampamento posto no mapa: id, tamanho, centro (m, onde ficam a fogueira e o baú) e nível dos monstros. */
export interface CampLayout {
  readonly id: string;
  readonly size: CampSize;
  readonly x: number;
  readonly z: number;
  readonly level: number;
}

/** Um monstro posto no mapa: id, papel, lugar (m), nível, acampamento ("" = solto) e se é o chefe. */
export interface MonsterLayout {
  readonly id: string;
  readonly role: "melee" | "ranged";
  readonly x: number;
  readonly z: number;
  readonly level: number;
  readonly camp: string;
  readonly campSize: CampSize | null;
  readonly boss: boolean;
}

/** Tudo o que um mapa da grade tem no chão. */
export interface MapLayout {
  readonly camps: readonly CampLayout[];
  readonly monsters: readonly MonsterLayout[];
}

/**
 * Acampamentos de um lado da grade em coordenadas "de lado": o lobby fica no −Z (borda de dentro, mais fraco) e a
 * borda de fora no +Z (mais forte). 4 pequenos perto da entrada, 3 médios no meio, o grande na ponta mais forte (entre
 * os arcos dos cantos), todos fora do quadrado do castelo e longe dos arcos.
 */
const SIDE_CAMPS: readonly { readonly size: CampSize; readonly x: number; readonly z: number }[] = [
  { size: "small", x: -45, z: -48 },
  { size: "small", x: 45, z: -48 },
  { size: "small", x: -52, z: -12 },
  { size: "small", x: 52, z: -12 },
  { size: "medium", x: -48, z: 28 },
  { size: "medium", x: 48, z: 28 },
  // Fora do eixo do portão do castelo (a rampa de entrada vai até 25 m do centro, [JOGO-29]): era (0, 33), em cima dela.
  { size: "medium", x: 22, z: 37 },
  { size: "large", x: 0, z: 60 },
];

/** Monstros soltos de um lado (coordenadas "de lado", como {@link SIDE_CAMPS}): no caminho entre os acampamentos. */
const SIDE_WANDERERS: readonly { readonly x: number; readonly z: number; readonly role: "melee" | "ranged" }[] = [
  { x: -22, z: -55, role: "melee" },
  { x: 22, z: -55, role: "melee" },
  { x: -64, z: -38, role: "ranged" },
  { x: 64, z: -38, role: "melee" },
  { x: -34, z: 2, role: "melee" },
  { x: 34, z: 2, role: "ranged" },
  { x: -64, z: 8, role: "melee" },
  { x: 64, z: 8, role: "melee" },
  { x: -26, z: 54, role: "ranged" },
  { x: 26, z: 54, role: "melee" },
];

/**
 * Converte um ponto "de lado" (lobby no −Z) para o mapa `map`: gira para que o −Z aponte para o lobby. Só para lados.
 */
function fromSideFrame(map: WorldMap, x: number, z: number): { readonly x: number; readonly z: number } {
  // Direção para fora do lobby (o +Z "de lado") = a casa do mapa na grade.
  const ox: number = map.gridX;
  const oz: number = map.gridZ;
  // Giro (sem espelhar): "de lado" +Z → (ox, oz) e "de lado" +X → (oz, −ox). "+ 0" troca −0 por 0.
  return { x: round2(x * oz + z * ox) + 0, z: round2(-x * ox + z * oz) + 0 };
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/**
 * Acampamentos de um canto em coordenadas "de canto" (u, v): a ponta de fora (mais forte, longe do lobby) fica em
 * (+75, +75) e a de dentro (mais fraca, a que encosta na diagonal do lobby) em (−75, −75). Os 2 arcos caem em
 * (−75, +55) e (+55, −75), no meio da faixa de nível. Pequenos na ponta de dentro, médios no meio, o grande (com o chefe)
 * na ponta de fora; todos fora do quadrado do castelo e longe dos arcos.
 */
const CORNER_CAMPS: readonly { readonly size: CampSize; readonly x: number; readonly z: number }[] = [
  { size: "small", x: -55, z: -55 },
  { size: "small", x: -55, z: -20 },
  { size: "small", x: -20, z: -55 },
  { size: "small", x: -32, z: -32 },
  { size: "medium", x: -50, z: 35 },
  { size: "medium", x: 35, z: -50 },
  { size: "medium", x: 35, z: 35 },
  { size: "large", x: 60, z: 60 },
];

/** Monstros soltos de um canto (coordenadas "de canto", como {@link CORNER_CAMPS}). */
const CORNER_WANDERERS: readonly { readonly x: number; readonly z: number; readonly role: "melee" | "ranged" }[] = [
  { x: -40, z: -68, role: "melee" },
  { x: -68, z: -40, role: "ranged" },
  { x: 0, z: -38, role: "melee" },
  { x: -38, z: 0, role: "melee" },
  { x: 15, z: -65, role: "ranged" },
  { x: -65, z: 15, role: "ranged" },
  { x: 60, z: -15, role: "melee" },
  { x: -15, z: 60, role: "melee" },
  { x: 20, z: 62, role: "ranged" },
  { x: 62, z: 20, role: "melee" },
];

/**
 * Converte um ponto "de canto" (ponta de fora em +u +v) para o mapa `map`: espelha cada eixo pelo sinal da casa na
 * grade. Só para cantos (o desenho é simétrico na diagonal, então espelhar não troca nada de lugar).
 */
function fromCornerFrame(map: WorldMap, u: number, v: number): { readonly x: number; readonly z: number } {
  return { x: round2(u * map.gridX) + 0, z: round2(v * map.gridZ) + 0 };
}

/**
 * "Quão longe do lobby" (0 na ponta de dentro, 1 na de fora) fica o ponto (x, z) do mapa: o nível sobe nessa direção.
 * Lado: da borda do lobby para a borda de fora. Canto: na diagonal, da quina que aponta para o lobby para a quina de
 * fora (os arcos ficam no meio).
 */
export function mapDepth(map: WorldMap, x: number, z: number): number {
  const along: number = x * map.gridX + z * map.gridZ;
  const span: number = MAP_HALF * (Math.abs(map.gridX) + Math.abs(map.gridZ));
  return Math.min(1, Math.max(0, (along + span) / (2 * span)));
}

/** Nível de um monstro no ponto (x, z) do mapa: da faixa do mapa, subindo com {@link mapDepth}. */
export function levelAt(map: WorldMap, x: number, z: number): number {
  return Math.round(map.minLevel + (map.maxLevel - map.minLevel) * mapDepth(map, x, z));
}

/**
 * Lugares dos monstros em volta da fogueira de um acampamento: em anéis (o grande tem dois), começando pelo lado de
 * dentro. `count` lugares, raio do acampamento `radius` (m).
 */
function campSpots(count: number, radius: number): { readonly x: number; readonly z: number }[] {
  const spots: { readonly x: number; readonly z: number }[] = [];
  // Até 8 no anel de fora; o resto num anel de dentro (o grande: 15 = 8 + 7).
  const rings: number[] = count <= 8 ? [count] : [8, count - 8];
  rings.forEach((amount: number, ring: number) => {
    const r: number = ring === 0 ? radius * 0.6 : radius * 0.3;
    for (let i = 0; i < amount; i++) {
      const angle: number = (i / amount) * Math.PI * 2 + ring * 0.4;
      spots.push({ x: round2(Math.sin(angle) * r), z: round2(Math.cos(angle) * r) });
    }
  });
  return spots;
}

/**
 * Acampamentos e monstros do mapa `map` (lado: {@link SIDE_CAMPS}; canto: {@link CORNER_CAMPS}). Ids estáveis:
 * acampamentos `<mapa>_p1..p4`, `_m1..m3`, `_g1`; monstros `<acampamento>_<n>`, chefe `<mapa>_chefe`, soltos
 * `<mapa>_solto_<n>`.
 */
export function mapLayout(map: WorldMap): MapLayout {
  const side: boolean = isSideMap(map);
  const place = (x: number, z: number): { readonly x: number; readonly z: number } => (side ? fromSideFrame(map, x, z) : fromCornerFrame(map, x, z));
  const campList = side ? SIDE_CAMPS : CORNER_CAMPS;
  const wanderers = side ? SIDE_WANDERERS : CORNER_WANDERERS;
  const camps: CampLayout[] = [];
  const monsters: MonsterLayout[] = [];
  const counters: Record<CampSize, number> = { small: 0, medium: 0, large: 0 };
  const letter: Record<CampSize, string> = { small: "p", medium: "m", large: "g" };
  for (const camp of campList) {
    counters[camp.size] += 1;
    const id = `${map.id}_${letter[camp.size]}${counters[camp.size]}`;
    const center = place(camp.x, camp.z);
    const level: number = levelAt(map, center.x, center.z);
    camps.push({ id, size: camp.size, x: center.x, z: center.z, level });
    const { melee, ranged } = CAMP_MONSTERS[camp.size];
    const spots = campSpots(melee + ranged, CAMP_RADIUS[camp.size]);
    const total: number = melee + ranged;
    spots.forEach((spot, index: number) => {
      // Os de longe espalhados por igual entre os de perto (exatamente `ranged` deles), não todos juntos.
      const role: "melee" | "ranged" = Math.floor(((index + 1) * ranged) / total) > Math.floor((index * ranged) / total) ? "ranged" : "melee";
      monsters.push({ id: `${id}_${index + 1}`, role, x: round2(center.x + spot.x), z: round2(center.z + spot.z), level, camp: id, campSize: camp.size, boss: false });
    });
    if (camp.size === "large") {
      // Chefe: o 16º do grande, um pouco à frente da fogueira (do lado de dentro), no nível máximo do mapa.
      const boss = side ? place(camp.x, camp.z - 2.5) : place(camp.x - 1.8, camp.z - 1.8);
      monsters.push({ id: `${map.id}_chefe`, role: "melee", x: boss.x, z: boss.z, level: map.maxLevel, camp: id, campSize: "large", boss: true });
    }
  }
  wanderers.forEach((wanderer, index: number) => {
    const point = place(wanderer.x, wanderer.z);
    monsters.push({ id: `${map.id}_solto_${index + 1}`, role: wanderer.role, x: point.x, z: point.z, level: levelAt(map, point.x, point.z), camp: "", campSize: null, boss: false });
  });
  return { camps, monsters };
}

/**
 * Lugares onde não nasce areia nem cogumelo num mapa: o quadrado do castelo, o chão dos acampamentos e a frente dos
 * arcos. Círculos (centro e raio em m) + o quadrado.
 */
export function gatherBlockers(map: WorldMap): { readonly x: number; readonly z: number; readonly radius: number }[] {
  const layout: MapLayout = mapLayout(map);
  return [
    ...layout.camps.map((camp) => ({ x: camp.x, z: camp.z, radius: CAMP_RADIUS[camp.size] + 3 })),
    ...mapExits(map).map((exit) => ({ x: exit.x, z: exit.z, radius: 8 })),
  ];
}

/** A saída como vai no `welcome` ([MUN-07]): sem o retângulo e o lugar de chegada (só o servidor usa). */
export function exitView(exit: ZoneExit): ExitView {
  return { to: exit.to, name: exit.name, minLevel: exit.minLevel, maxLevel: exit.maxLevel, x: exit.x, z: exit.z, facing: exit.facing, closed: exit.closed };
}

/**
 * Paredes dos acampamentos ([JOGO-18]): a paliçada do médio e do grande (anel com uma abertura virada para a praça) e
 * as 4 torres do grande. Mesma geometria do modelo (`templates.palicada`/`forte` em mmo-create/jobs/mundo/biomas.json):
 * paliçada a 9,2 m (médio) e 11,6 m (grande) do centro, abertura de 2,8 m / 2,6 m para quem entra; o modelo gira com o
 * acampamento para a frente (+Z do modelo) olhar a origem. O pequeno não tem parede.
 */
const CAMP_WALL_RING: Readonly<Record<CampSize, { readonly radius: number; readonly gapHalf: number } | null>> = {
  small: null,
  medium: { radius: 9.2, gapHalf: 1.4 },
  large: { radius: 11.6, gapHalf: 1.3 },
};

/** Torres do acampamento grande no modelo (x, z em m; +Z = frente) e o raio que bloqueiam (m, já com o jogador). */
const FORT_TOWERS: readonly { readonly x: number; readonly z: number }[] = [
  { x: -6.2, z: -9.4 },
  { x: 6.2, z: -9.4 },
  { x: 9.8, z: 6.6 },
  { x: -9.8, z: 6.6 },
];
const FORT_TOWER_RADIUS = 1.7;

/**
 * Objetos de cenário que bloqueiam dentro de cada acampamento (barracas, totem e o trono): círculos no quadro do modelo
 * (x, z em m; +Z = frente, como {@link FORT_TOWERS}) com o raio já somado ao corpo do jogador (0,4 m). Mesmas posições
 * dos modelos `templates.campina`/`palicada`/`forte` em mmo-create/jobs/mundo/biomas.json (barraca 2,2×2,6 m, totem
 * 1,1×0,7 m, trono 2,8×2,2 m). Os pequenos itens (caixote, barril, fogueira, baú) não bloqueiam.
 * ATENÇÃO: mudou o desenho do acampamento em biomas.json → mude aqui.
 */
const BARRACA_RADIUS = 1.6;
const TOTEM_RADIUS = 0.7;
const THRONE_RADIUS = 1.8;
const CAMP_PROPS: Readonly<Record<CampSize, readonly WallPost[]>> = {
  small: [
    { x: -3.6, z: -3.2, radius: BARRACA_RADIUS },
    { x: 3.6, z: -3.4, radius: BARRACA_RADIUS },
  ],
  medium: [
    { x: -4.6, z: -4.2, radius: BARRACA_RADIUS },
    { x: 0, z: -6.4, radius: BARRACA_RADIUS },
    { x: 4.6, z: -4.2, radius: BARRACA_RADIUS },
    { x: 3.2, z: 3.6, radius: TOTEM_RADIUS },
  ],
  large: [
    { x: -4.6, z: -4.4, radius: BARRACA_RADIUS },
    { x: 0, z: -5.8, radius: BARRACA_RADIUS },
    { x: 4.6, z: -4.4, radius: BARRACA_RADIUS },
    { x: 0, z: -9.4, radius: TOTEM_RADIUS },
  ],
};
/** Acampamento grande do mapa do trono ([JOGO-18]): o trono toma o lugar das barracas rasgadas e do totem. */
const THRONE_CAMP_PROPS: readonly WallPost[] = [{ x: 0, z: -6, radius: THRONE_RADIUS }];

/** Paredes, torres e objetos dos acampamentos de [map], em coordenadas do mundo. */
export function campWallsOf(layout: MapLayout, mapId: string = ""): CampWalls {
  const rings: WallRing[] = [];
  const posts: WallPost[] = [];
  for (const camp of layout.camps) {
    const ring = CAMP_WALL_RING[camp.size];
    const length: number = Math.sqrt(camp.x * camp.x + camp.z * camp.z);
    // Frente do modelo virada para a origem (a praça).
    // Arredondada a 4 casas: vai no welcome e cliente e servidor usam o mesmo número.
    const gapX: number = length === 0 ? 0 : Math.round((-camp.x / length) * 10000) / 10000;
    const gapZ: number = length === 0 ? 1 : Math.round((-camp.z / length) * 10000) / 10000;
    // Giro do modelo: (x, z) → (x·cos + z·sin, −x·sin + z·cos), com sin = gapX e cos = gapZ.
    const place = (item: { readonly x: number; readonly z: number }, radius: number): void => {
      posts.push({ x: round2(camp.x + item.x * gapZ + item.z * gapX), z: round2(camp.z - item.x * gapX + item.z * gapZ), radius });
    };
    const props: readonly WallPost[] = camp.size === "large" && mapId === "trono" ? THRONE_CAMP_PROPS : CAMP_PROPS[camp.size];
    for (const prop of props) place(prop, prop.radius);
    if (ring === null) continue;
    rings.push({ x: camp.x, z: camp.z, radius: ring.radius, gapX, gapZ, gapHalf: ring.gapHalf });
    if (camp.size !== "large") continue;
    for (const tower of FORT_TOWERS) place(tower, FORT_TOWER_RADIUS);
  }
  // O castelo das guildas ([JOGO-29]) está no centro de TODO mapa da grade (o lobby usa LOBBY_WALLS).
  return { rings, posts, boxes: castleBoxes() };
}

/**
 * Cenário do lobby que bloqueia ([CRIA-11], mmo-create/jobs/lobby-voxel `place`): as 6 estações e o estande nos encaixes
 * da praça, os 6 pilares, as 4 árvores, os 2 bancos, as 4 torres do castelo e os 4 estandartes. Círculos em metros, já com o corpo do jogador
 * (0,4 m). Estações ≤ 1,6 m para o jogador ainda ficar a menos de 4 m do NPC (a janela abre por proximidade). A torre
 * de menagem fica além do muro ({@link LOBBY_WALL_RADIUS}), então não entra.
 * ATENÇÃO: mudou o `place` do lobby → mude aqui.
 */
export const LOBBY_WALLS: CampWalls = {
  rings: [],
  posts: [
    // Estações (Mercador, Armazém, Ferreiro, Coliseu, Alquimia, Loja premium) nos encaixes de 6,8 m.
    ...[0, 60, 120, 180, 240, 300].map((degrees: number): WallPost => {
      const angle: number = (degrees * Math.PI) / 180;
      return { x: round2(Math.sin(angle) * 6.8), z: round2(Math.cos(angle) * 6.8), radius: 1.6 };
    }),
    // Pilares da praça.
    { x: 4.75, z: 8.23, radius: 1 },
    { x: 9.5, z: 0, radius: 1 },
    { x: 4.75, z: -8.23, radius: 1 },
    { x: -4.75, z: -8.23, radius: 1 },
    { x: -9.5, z: 0, radius: 1 },
    { x: -4.75, z: 8.23, radius: 1 },
    // Árvores (só o tronco bloqueia).
    { x: 13.98, z: -2.47, radius: 0.9 },
    { x: -13.98, z: -2.47, radius: 0.9 },
    { x: 9.13, z: -10.88, radius: 0.9 },
    { x: -9.13, z: -10.88, radius: 0.9 },
    // Bancos.
    { x: -7.97, z: 9.5, radius: 1 },
    { x: -11.98, z: 3.21, radius: 1 },
    // Torres de telhado azul do castelo (4,8 × 4,8 m, no muro a 17,6 m; o jogador anda até 16,5 m).
    { x: 15.24, z: 8.8, radius: 2.6 },
    { x: 15.24, z: -8.8, radius: 2.6 },
    { x: -15.24, z: -8.8, radius: 2.6 },
    { x: -15.24, z: 8.8, radius: 2.6 },
    // Estandartes.
    { x: 8.15, z: -14.12, radius: 0.6 },
    { x: -8.15, z: -14.12, radius: 0.6 },
    { x: -8.15, z: 14.12, radius: 0.6 },
    { x: 8.15, z: 14.12, radius: 0.6 },
  ],
};
