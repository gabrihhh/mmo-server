import assert from "assert";

import { adminHint, type AdminHint, type AdminHintContext } from "../src/items/adminHints.js";

const CTX: AdminHintContext = { players: ["Ana", "Beto", "patara"], maps: ["campina", "bosque"] };

/** A ajuda de `text` (falha se não for comando). */
function hint(text: string): AdminHint {
  const result: AdminHint | null = adminHint(text, CTX);
  assert.ok(result !== null);
  return result;
}

describe("ajuda de digitação dos comandos do admin ([JOGO-43])", () => {
  it("texto que não começa com / não é comando", () => {
    assert.strictEqual(adminHint("oi", CTX), null);
  });

  it("só / lista os comandos; o que foi digitado filtra", () => {
    assert.deepStrictEqual(hint("/").options.map((o) => o.value), ["give", "upgrade", "castelo"]);
    const filtered: AdminHint = hint("/up");
    assert.deepStrictEqual(filtered.options.map((o) => o.value), ["upgrade"]);
    assert.strictEqual(filtered.start, 1);
    assert.strictEqual(filtered.example, "/upgrade chest 10 dano");
  });

  it("/give: jogador, depois item (pelo id ou pelo nome), depois quantidade sem sugestões", () => {
    const player: AdminHint = hint("/give a");
    assert.strictEqual(player.active, 1);
    assert.strictEqual(player.start, 6);
    assert.deepStrictEqual(player.options.map((o) => o.value), ["Ana", "patara"]);
    const byId: AdminHint = hint("/give Ana knight_h");
    assert.strictEqual(byId.options[0]?.value, "knight_helm");
    assert.strictEqual(byId.start, "/give Ana ".length);
    const count: AdminHint = hint("/give Ana knight_helm ");
    assert.strictEqual(count.active, 3);
    assert.deepStrictEqual(count.params, ["/give", "<jogador>", "<item>", "[quantidade]"]);
    assert.strictEqual(count.options.length, 0);
  });

  it("/upgrade: espaço, níveis, atributo em português", () => {
    assert.deepStrictEqual(hint("/upgrade ").options.map((o) => o.value), ["head", "chest", "hand", "feet"]);
    assert.strictEqual(hint("/upgrade chest ").active, 2);
    assert.strictEqual(hint("/upgrade chest 10 d").options[0]?.value, "dano");
  });

  it("/castelo: as partes mudam conforme ouro ou bolsa", () => {
    assert.deepStrictEqual(hint("/castelo ouro campina ").params, ["/castelo", "<ouro|bolsa>", "<mapa>", "<valor>"]);
    assert.deepStrictEqual(hint("/castelo bolsa ").params, ["/castelo", "<ouro|bolsa>", "<mapa>"]);
    assert.deepStrictEqual(hint("/castelo ouro b").options.map((o) => o.value), ["bosque"]);
  });

  it("comando desconhecido e parte a mais não têm sugestão", () => {
    assert.deepStrictEqual(hint("/xyz a").params, []);
    assert.strictEqual(hint("/give Ana knight_helm 5 sobrou").active, -1);
  });
});
