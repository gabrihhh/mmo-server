/**
 * `npm run world:export` ([MUN-07]): grava, a partir de `src/zones/world.ts` (a fonte da verdade do mundo):
 * - `../mmo-create/jobs/mundo/layout.json`: para cada mapa da grade, os acampamentos (tamanho, centro, raio), os arcos
 *   (lugar, para onde leva, fechado ou não) e o quadrado do castelo; e os portões do lobby. O
 *   `npm run create -- world` do mmo-create monta os mapas voxel com isto ([CRIA-13]);
 * - `../mmo-client/assets/zones/<mapa>/<mapa>_info.json`: a zona de nível (o mapa inteiro: um bioma só, sem divisão) e
 *   as fogueiras de cada mapa aberto ([JOGO-18]), lidos por `ZoneInfo` no cliente.
 * Rodar sempre que um acampamento, arco ou mapa mudar em `world.ts` e commitar os arquivos nos dois repositórios.
 */
import { mkdirSync, writeFileSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

import {
  CAMP_RADIUS,
  CASTLE_HALF,
  MAP_HALF,
  WORLD_MAPS,
  lobbyExits,
  mapExits,
  mapLayout,
  type Rect,
  type WorldMap,
  type ZoneExit,
} from "../src/zones/world.js";

const here: string = dirname(fileURLToPath(import.meta.url));
/** Arquivo do layout no mmo-create. */
const CREATE_LAYOUT: string = resolve(here, "../../mmo-create/jobs/mundo/layout.json");
/** Pasta das zonas no mmo-client. */
const CLIENT_ZONES: string = resolve(here, "../../mmo-client/assets/zones");

/** Tamanho (m) do fogo animado das fogueiras dos acampamentos no cliente (igual ao do mapa 0-40). */
const FIRE_SIZE = 1.85;

/** Um arco como o mmo-create precisa (lugar, direção, fechado). */
function archOf(exit: ZoneExit): { readonly at: readonly [number, number]; readonly facing: number; readonly to: string; readonly closed: boolean } {
  return { at: [exit.x, exit.z], facing: exit.facing, to: exit.to, closed: exit.closed };
}

/** A zona de nível de um mapa: o mapa inteiro, com o nome e a faixa dele (cada mapa é um bioma só, [MUN-07]). */
function regionOf(map: WorldMap): { readonly name: string; readonly minLevel: number; readonly maxLevel: number; readonly rect: Rect } {
  return { name: map.name, minLevel: map.minLevel, maxLevel: map.maxLevel, rect: { minX: -MAP_HALF, maxX: MAP_HALF, minZ: -MAP_HALF, maxZ: MAP_HALF } };
}

/** Contorno (x, z) de um retângulo, no sentido do arquivo do exportador antigo. */
function outline(rect: Rect): number[][] {
  return [
    [rect.minX, rect.minZ],
    [rect.maxX, rect.minZ],
    [rect.maxX, rect.maxZ],
    [rect.minX, rect.maxZ],
  ];
}

const layout = {
  _doc: "Gerado por mmo-server `npm run world:export` (src/zones/world.ts). Não editar à mão: mudou o mundo → mudar lá e rodar de novo.",
  half: MAP_HALF,
  castleHalf: CASTLE_HALF,
  lobbyGates: lobbyExits().map(archOf),
  maps: WORLD_MAPS.map((map) => {
    const ground = mapLayout(map);
    return {
      id: map.id,
      name: map.name,
      minLevel: map.minLevel,
      maxLevel: map.maxLevel,
      grid: [map.gridX, map.gridZ],
      open: map.open,
      camps: ground.camps.map((camp) => ({ id: camp.id, size: camp.size, at: [camp.x, camp.z], radius: CAMP_RADIUS[camp.size] })),
      arches: mapExits(map).map(archOf),
    };
  }),
};

mkdirSync(dirname(CREATE_LAYOUT), { recursive: true });
writeFileSync(CREATE_LAYOUT, `${JSON.stringify(layout, null, 1)}\n`);
console.log(`layout: ${CREATE_LAYOUT}`);

for (const map of WORLD_MAPS.filter((m) => m.open)) {
  const ground = mapLayout(map);
  const info = {
    regions: [regionOf(map)].map((area) => ({
      name: area.name,
      minLevel: area.minLevel,
      maxLevel: area.maxLevel,
      outer: outline(area.rect),
      holes: [],
      label: [(area.rect.minX + area.rect.maxX) / 2, (area.rect.minZ + area.rect.maxZ) / 2],
    })),
    fires: ground.camps.map((camp) => ({ x: camp.x, y: 0, z: camp.z, size: FIRE_SIZE, clearRadius: CAMP_RADIUS[camp.size] })),
  };
  const file: string = resolve(CLIENT_ZONES, map.id, `${map.id}_info.json`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(info, null, 1)}\n`);
  console.log(`info: ${file}`);
}
