import assert from "assert";

import { isValidUsername } from "../src/accounts/credentials.js";
import { NAME_RESERVATION_MS, RENAME_COOLDOWN_MS, checkRename, isForbiddenUsername, nameVariantKey, nextNameKeys, type NameKey } from "../src/accounts/names.js";

const NOW = 2_000_000_000_000;
const DAY = 24 * 3600 * 1000;

describe("nomes proibidos ([INFRA-07], [JOGO-38])", () => {
  it("recusa Admin, GM, Suporte, Moderador, Patara e Convidado em qualquer variação", () => {
    for (const name of ["Admin", "Adm1n", "ADMIN_2", "GM", "G_M", "gm1", "Gm22", "Suporte_", "5uporte", "MODERADOR", "Moderador_X", "Patara", "Patara7", "P4tara", "Convidado", "convidado_9"]) {
      assert.strictEqual(isForbiddenUsername(name, false), true, name);
    }
  });

  it("aceita nomes comuns parecidos", () => {
    for (const name of ["Agmar", "Gabriel", "Gmaster", "Sup", "Pata", "Mago_99"]) {
      assert.strictEqual(isForbiddenUsername(name, false), false, name);
    }
  });

  it("Convidado_<n> só no cadastro com o e-mail de convidado", () => {
    assert.strictEqual(isForbiddenUsername("Convidado_12345", true), false);
    assert.strictEqual(isForbiddenUsername("Convidado_12345", false), true);
    assert.strictEqual(isForbiddenUsername("Convidado_abc", true), true, "só números");
    assert.strictEqual(isForbiddenUsername("Admin", true), true, "e-mail de convidado não libera outros proibidos");
  });

  it("nameVariantKey: minúsculas, sem _ e números parecidos trocados", () => {
    assert.strictEqual(nameVariantKey(" Adm1n_ "), "admin");
    assert.strictEqual(nameVariantKey("5UP0R73"), "suporte");
  });

  it("checkRename: formato, proibido, igual ao atual; só maiúsculas é aceito", () => {
    const me = { username: "Gabriel", renamedAt: null, nameKeys: [{ key: "gabriel", username: "Gabriel", until: null }] };
    assert.deepStrictEqual(checkRename(me, "ab", NOW, isValidUsername), { ok: false, reason: "invalid_username" });
    assert.deepStrictEqual(checkRename(me, "Admin_7", NOW, isValidUsername), { ok: false, reason: "username_forbidden" });
    assert.deepStrictEqual(checkRename(me, "Gabriel", NOW, isValidUsername), { ok: false, reason: "same_username" });
    assert.deepStrictEqual(checkRename(me, "GABRIEL", NOW, isValidUsername), { ok: true, returning: false });
    assert.deepStrictEqual(checkRename(me, "Convidado_12", NOW, isValidUsername), { ok: false, reason: "username_forbidden" });
  });

  it("espera de 30 dias entre trocas, com a data de quando pode", () => {
    const me = { username: "Novo", renamedAt: NOW - 10 * DAY, nameKeys: [{ key: "novo", username: "Novo", until: null }] };
    assert.deepStrictEqual(checkRename(me, "Outro", NOW, isValidUsername), { ok: false, reason: "rename_cooldown", availableAt: NOW - 10 * DAY + RENAME_COOLDOWN_MS });
    assert.deepStrictEqual(checkRename({ ...me, renamedAt: NOW - 31 * DAY }, "Outro", NOW, isValidUsername), { ok: true, returning: false });
  });

  it("voltar ao nome reservado próprio não espera; nextNameKeys reserva o antigo e limpa os vencidos", () => {
    const keys: NameKey[] = [
      { key: "novo", username: "Novo", until: null },
      { key: "antigo", username: "Antigo", until: NOW + 5 * DAY },
      { key: "velho", username: "Velho", until: NOW - 1 },
    ];
    const me = { username: "Novo", renamedAt: NOW - DAY, nameKeys: keys };
    assert.deepStrictEqual(checkRename(me, "Antigo", NOW, isValidUsername), { ok: true, returning: true });
    assert.strictEqual(checkRename(me, "Velho", NOW, isValidUsername).ok, false, "reserva vencida não livra da espera");
    assert.deepStrictEqual(nextNameKeys(keys, "Novo", "Antigo", NOW), [
      { key: "antigo", username: "Antigo", until: null },
      { key: "novo", username: "Novo", until: NOW + NAME_RESERVATION_MS },
    ]);
    assert.deepStrictEqual(nextNameKeys([{ key: "novo", username: "Novo", until: null }], "Novo", "NOVO", NOW), [{ key: "novo", username: "NOVO", until: null }], "só maiúsculas: nada reservado");
  });
});
