import assert from "assert";

import { groupKeyOf, hordeRanking, makeRun, type HordeRun } from "../src/horde/runs.js";
import { HordeQueue } from "../src/horde/queue.js";
import { dayKey } from "../src/progression/ranking.js";

/** Ranking por grupo e fila da Horda (plan-6). */

const DAY = 86_400_000;
/** Um meio-dia de Brasília qualquer (evita virar o dia no teste). */
const T0 = Date.UTC(2026, 11, 15, 15, 0, 0);

const member = (id: string): { id: string; name: string } => ({ id, name: id.toUpperCase() });

describe("ranking da Horda (plan-6)", () => {
  it("groupKey não depende da ordem dos membros; outro membro = outro grupo", () => {
    assert.strictEqual(groupKeyOf(["b", "a"]), groupKeyOf(["a", "b"]));
    assert.notStrictEqual(groupKeyOf(["a", "b"]), groupKeyOf(["a", "c"]));
    assert.strictEqual(makeRun([member("b"), member("a")], 5, T0).groupKey, "a|b");
    assert.deepStrictEqual(makeRun([member("b"), member("a")], 5, T0).names, ["A", "B"]);
  });

  it("só a melhor partida de cada grupo; desempate por quem chegou primeiro", () => {
    const runs: HordeRun[] = [
      makeRun([member("a"), member("b")], 10, T0 + 5000),
      makeRun([member("a"), member("b")], 15, T0 + 9000),
      makeRun([member("a"), member("b")], 12, T0 + 1000),
      makeRun([member("c")], 15, T0 + 3000),
      makeRun([member("d")], 15, T0 + 3000),
      makeRun([member("e")], 3, T0),
    ];
    const rows = hordeRanking(runs, "global", T0 + 10_000, 100);
    assert.deepStrictEqual(
      rows.map((r) => [r.rank, r.names.join("+"), r.wave]),
      [
        [1, "C", 15],
        [2, "D", 15],
        [3, "A+B", 15],
        [4, "E", 3],
      ],
      "C e D chegaram antes de A+B na horda 15",
    );
  });

  it("mesma horda, quem chegou primeiro fica na frente; mesmo grupo repetido mantém o primeiro", () => {
    const runs = [makeRun([member("a")], 8, T0 + 100), makeRun([member("a")], 8, T0 + 50), makeRun([member("b")], 8, T0 + 70)];
    const rows = hordeRanking(runs, "global", T0, 100);
    assert.deepStrictEqual(rows.map((r) => r.names.join()), ["A", "B"]);
  });

  it("dia, semana e global filtram pelo período; o limite corta a tabela", () => {
    const old = makeRun([member("a")], 20, T0 - 10 * DAY);
    const yesterday = makeRun([member("b")], 9, T0 - DAY);
    const today = makeRun([member("c")], 4, T0);
    const runs = [old, yesterday, today];
    assert.strictEqual(dayKey(T0), today.dayKey);
    assert.deepStrictEqual(hordeRanking(runs, "daily", T0, 100).map((r) => r.names.join()), ["C"]);
    assert.deepStrictEqual(hordeRanking(runs, "global", T0, 100).map((r) => r.names.join()), ["A", "B", "C"]);
    assert.strictEqual(hordeRanking(runs, "global", T0, 2).length, 2);
    // A semana de ontem pode ser a mesma de hoje ou a anterior, mas nunca inclui a de 10 dias atrás.
    assert.ok(!hordeRanking(runs, "weekly", T0, 100).some((r) => r.names.join() === "A"));
  });
});

describe("fila da Horda (plan-6)", () => {
  it("solo: partida encontrada na hora; aceitou → começa", () => {
    const q = new HordeQueue({ acceptWindowMs: 1000 });
    assert.deepStrictEqual(q.join("a", ["a"]), { ok: true });
    assert.strictEqual(q.status("a").kind, "queued");
    const found = q.tryMatch(0, 0);
    assert.strictEqual(found.length, 1);
    assert.strictEqual(q.status("a").kind, "pending");
    const result = q.accept("a");
    assert.ok(typeof result === "object" && result.kind === "start" && result.ticket.memberIds.join() === "a");
    assert.strictEqual(q.status("a").kind, "none");
  });

  it("grupo de 12: todos têm de aceitar; recusa cancela tudo sem punição (podem entrar de novo)", () => {
    const q = new HordeQueue({ acceptWindowMs: 1000 });
    const ids = Array.from({ length: 12 }, (_, i) => `p${i + 1}`);
    assert.deepStrictEqual(q.join("p1", ids), { ok: true });
    q.tryMatch(0, 0);
    for (const id of ids.slice(0, 11)) assert.strictEqual(q.accept(id), "waiting");
    const resolution = q.decline("p12");
    assert.ok(resolution !== null && resolution.kind === "cancel" && resolution.reason === "declined" && resolution.by.join() === "p12");
    for (const id of ids) assert.strictEqual(q.status(id).kind, "none", "todos ficam livres");
    assert.deepStrictEqual(q.join("p1", ids), { ok: true }, "sem bloqueio");
  });

  it("estourou a janela: cancela e aponta quem não aceitou", () => {
    const q = new HordeQueue({ acceptWindowMs: 1000 });
    q.join("a", ["a", "b", "c"]);
    q.tryMatch(0, 0);
    q.accept("a");
    assert.deepStrictEqual(q.expire(999), []);
    const [r] = q.expire(1000);
    assert.ok(r !== undefined && r.kind === "cancel" && r.reason === "timeout" && r.by.join() === "b,c");
    assert.deepStrictEqual(q.players(), []);
  });

  it("um jogador só em uma entrada; sair da fila ou do lobby derruba a entrada inteira", () => {
    const q = new HordeQueue();
    assert.deepStrictEqual(q.join("a", ["a", "b"]), { ok: true });
    assert.deepStrictEqual(q.join("b", ["b"]), { ok: false, reason: "already_queued" });
    assert.deepStrictEqual(q.join("c", ["c", "a"]), { ok: false, reason: "already_queued" });
    const left = q.leave("b");
    assert.ok(left !== null && left.kind === "cancel" && left.reason === "left");
    assert.strictEqual(q.status("a").kind, "none");
    assert.strictEqual(q.leave("a"), null);
  });

  it("limite de partidas simultâneas: espera vaga", () => {
    const q = new HordeQueue({ maxActiveMatches: 1 });
    q.join("a", ["a"]);
    q.join("b", ["b"]);
    assert.strictEqual(q.tryMatch(0, 0).length, 1);
    assert.strictEqual(q.status("b").kind, "queued");
    assert.strictEqual(q.tryMatch(0, 0).length, 0, "em aceite já ocupa a vaga");
  });
});
