import type { DummyConfig } from "../zones/Zone.js";
import { monsterOf } from "../zones/zones.js";
import { WORLD_MAPS, type MonsterLayout, type WorldMap } from "../zones/world.js";

/**
 * Hordas do modo Horda (mmo-docs [JOGO-42], plans/plan-6/spec.md). Funções puras (o sorteio vem de fora): quantos
 * monstros, que monstros, onde nascem e os tempos de cada fase. Nada aqui conhece sessão, zona ou rede.
 */

/** Raio (m) do muro redondo da arena da Horda (o mesmo tamanho do Coliseu, provisório). */
export const HORDE_RADIUS = 20;
/** Monstros por horda (fixo, sem chefe). */
export const HORDE_SIZE = 20;
/** A votação "sair ou ficar" abre ao limpar a horda 5, 10, 15... */
export const HORDE_VOTE_EVERY = 5;
/** Contagem (s) antes da horda 1: 5-4-3-2-1. */
export const COUNTDOWN_START = 5;
/** Contagem (s) entre uma horda e a seguinte: 3-2-1. */
export const COUNTDOWN_NEXT = 3;
/** Prazo (s) da votação. */
export const VOTE_SECONDS = 15;
/** Prazo (s) para todos abrirem a arena; passou disso a partida é cancelada, sem prêmio nem ranking. */
export const LOADING_SECONDS = 30;
/** Fração do raio onde os monstros nascem (na borda, um pouco para dentro do muro). */
export const SPAWN_RADIUS_FRACTION = 0.92;

/**
 * Percepção/desistência (m) dos monstros da Horda: maior que o diâmetro da arena, então eles enxergam todo mundo e nunca
 * voltam para casa ("sem desistir do alvo").
 */
export const HORDE_SENSE_RADIUS = 200;

/** `true` se ao limpar a horda `wave` abre a votação (5, 10, 15...; `every` = de quantas em quantas, os testes encurtam). */
export function isVoteWave(wave: number, every: number = HORDE_VOTE_EVERY): boolean {
  return wave >= every && wave % every === 0;
}

/** Um monstro sorteado da horda: o mapa de onde vem a aparência e a posição/papel dele. */
export interface HordeSpawn {
  readonly map: WorldMap;
  readonly layout: MonsterLayout;
}

/** Id do monstro `index` (0 a {@link HORDE_SIZE} − 1) da horda `wave`. */
export function monsterIdOf(wave: number, index: number): string {
  return `horde_${wave}_${index}`;
}

/**
 * Os {@link HORDE_SIZE} monstros (`size`, os testes mudam) da horda `wave`: nível = `wave`; cada um com um mapa sorteado (aparência e golpes
 * dele) e o papel corpo a corpo ou à distância sorteado (50%); espalhados na borda de `radius` m com o ângulo
 * sorteado dentro da "fatia" de cada um (não nascem todos no mesmo ponto). Ids únicos por horda.
 */
export function monsterLayoutsFor(wave: number, radius: number, random: () => number, size: number = HORDE_SIZE): HordeSpawn[] {
  const spawns: HordeSpawn[] = [];
  const slice: number = (Math.PI * 2) / Math.max(1, size);
  // Começa num ângulo sorteado para a primeira horda não nascer sempre do mesmo lado.
  const start: number = random() * Math.PI * 2;
  for (let index = 0; index < size; index++) {
    const map: WorldMap | undefined = WORLD_MAPS[Math.floor(random() * WORLD_MAPS.length)];
    if (map === undefined) throw new Error("sem mapas no mundo");
    const angle: number = start + slice * index + slice * random();
    const distance: number = radius * SPAWN_RADIUS_FRACTION;
    spawns.push({
      map,
      layout: {
        id: monsterIdOf(wave, index),
        role: random() < 0.5 ? "melee" : "ranged",
        x: Math.round(Math.cos(angle) * distance * 100) / 100,
        z: Math.round(Math.sin(angle) * distance * 100) / 100,
        level: wave,
        camp: "",
        campSize: null,
        boss: false,
      },
    });
  }
  return spawns;
}

/**
 * Os monstros da horda `wave` prontos para a zona ({@link monsterOf} do mapa sorteado, com o jeito da Horda: nunca
 * renascem, enxergam a arena toda e não desistem do alvo).
 */
export function hordeMonsters(wave: number, radius: number, random: () => number, size: number = HORDE_SIZE): DummyConfig[] {
  return monsterLayoutsFor(wave, radius, random, size).map(({ map, layout }) => {
    const config: DummyConfig = monsterOf(map, layout);
    const behavior = config.behavior;
    return {
      ...config,
      respawnSeconds: Number.POSITIVE_INFINITY,
      behavior: behavior?.kind === "zombie" ? { ...behavior, aggroRadius: HORDE_SENSE_RADIUS, leashRadius: HORDE_SENSE_RADIUS } : behavior,
    };
  });
}
