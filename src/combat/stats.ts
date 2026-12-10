/**
 * Números do combate (placeholders). Ver mmo-docs [JOGO-05].
 * Tudo em unidades do jogo: vida/mana em pontos, tempo em segundos, distância em metros.
 */

/** Vida e mana máximas do jogador. */
export const PLAYER_MAX_HP = 100;
export const PLAYER_MAX_MANA = 100;

/**
 * Regeneração por segundo, em fração da vida/mana MÁXIMA (enquanto vivo): 2% e 5% por segundo, então encher do zero
 * leva sempre ~50 s e ~20 s em qualquer nível ([JOGO-31]). No nível 0 dá os mesmos 2 e 5 pontos de antes.
 * A **vida não regenera "Em combate"** ([JOGO-33]): lá só sobe por habilidade de cura ou poção; a mana regenera sempre.
 * > mudança (2026-11-29): eram 2 e 5 pontos fixos (no nível 100, com 200 de vida, a vida levava 100 s para encher).
 * > mudança (2026-12-09): a vida parou de regenerar em combate (pedido do dono).
 */
export const HP_REGEN_FRACTION_PER_SECOND = 0.02;
export const MANA_REGEN_FRACTION_PER_SECOND = 0.05;

/**
 * Tempo até o jogador renascer **sozinho** (no spawn, vida/mana cheias). Antes disso ele renasce quando tocar em
 * "Renascer" na tela de morte ([JOGO-21], mensagem `respawn`). Era 5 s automático até 2026-11-15.
 */
export const PLAYER_RESPAWN_SECONDS = 60;

/** Vida do boneco de treino e o tempo até ele reaparecer. Boneco não regenera. */
export const DUMMY_MAX_HP = 200;
export const DUMMY_RESPAWN_SECONDS = 5;

/**
 * Folga somada ao alcance do ataque (m). Compensa a diferença entre o que o cliente vê (outros
 * jogadores 100 ms no passado) e a posição atual no servidor, para não "errar" por centímetros.
 */
export const RANGE_TOLERANCE = 0.5;
