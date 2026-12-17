/**
 * Votação "sair ou ficar" da Horda (mmo-docs [JOGO-42], plans/plan-6/spec.md): abre ao limpar a horda 5, 10, 15...
 * Puro (o relógio e a lista de quem está online vêm de quem usa).
 *
 * - **Todos votam**, inclusive os mortos; quem caiu ou não votou conta como **ficar**.
 * - Sai só com **maioria dos membros** (mais da metade); **empate = ficar**.
 * - Fecha antes do prazo quando todos os que estão online já votaram ({@link isComplete}).
 */

/** O voto de um jogador. */
export type HordeChoice = "stay" | "leave";

/** Resultado da votação: seguir para a horda seguinte ou sair com o prêmio. */
export type HordeVoteOutcome = "stay" | "leave";

/** Uma votação aberta para a lista fixa de membros da partida. */
export class HordeVote {
  private readonly choices: Map<string, HordeChoice> = new Map();

  /** `members` = todos os jogadores da partida (online ou não, vivos ou mortos). */
  constructor(private readonly members: readonly string[]) {}

  /** Registra (ou troca, até a votação fechar) o voto de `id`. `false` se `id` não é membro. */
  cast(id: string, choice: HordeChoice): boolean {
    if (!this.members.includes(id)) return false;
    this.choices.set(id, choice);
    return true;
  }

  /** Quem já votou, com o voto. */
  votes(): ReadonlyMap<string, HordeChoice> {
    return this.choices;
  }

  /** Quantos votaram. */
  get voted(): number {
    return this.choices.size;
  }

  /** `true` quando cada membro de `online` já votou (fecha antes do prazo). Ninguém online = completa. */
  isComplete(online: ReadonlySet<string>): boolean {
    return this.members.every((id) => !online.has(id) || this.choices.has(id));
  }

  /** O resultado agora: `leave` só se mais da metade dos membros votou sair; senão `stay`. */
  resolve(): HordeVoteOutcome {
    let leaves = 0;
    for (const choice of this.choices.values()) if (choice === "leave") leaves++;
    return leaves * 2 > this.members.length ? "leave" : "stay";
  }
}
