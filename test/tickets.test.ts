import assert from "assert";

import {
  CLOSED_VISIBLE_MS,
  MAX_OPEN_TICKETS,
  Tickets,
  cleanTicketText,
  readTicket,
  type Ticket,
  type TicketContext,
} from "../src/social/tickets.js";

/** Regras dos tickets ([SOC-10]): limite de 3 abertos, estados, resposta final, aviso e sumir da lista em 7 dias. */

const CONTEXT: TicketContext = { device: "Moto G", platform: "android", pack: 220, zone: "lobby", x: 1, z: 2 };

describe("tickets (regras)", () => {
  let saved: Ticket[];
  let tickets: Tickets;

  beforeEach(() => {
    saved = [];
    tickets = new Tickets({ save: (t): void => void saved.push(t) });
  });

  it("limpa o texto: título numa linha, descrição com quebras; vazio ou longo demais = null", () => {
    assert.strictEqual(cleanTicketText("  oi \n  gente\t ", 60, false), "oi gente");
    assert.strictEqual(cleanTicketText("linha 1\r\n\n\n\nlinha  2 ", 1000, true), "linha 1\n\nlinha 2");
    assert.strictEqual(cleanTicketText("   \n ", 60, false), null);
    assert.strictEqual(cleanTicketText("x".repeat(61), 60, false), null);
  });

  it("no máximo 3 abertos/em andamento por jogador; fechar libera a vaga", () => {
    const ids: string[] = [];
    for (let i = 0; i < MAX_OPEN_TICKETS; i++) {
      const t = tickets.create("p1", "Ana", "bug", `bug ${i}`, "texto", CONTEXT, 1000 + i);
      assert.ok(typeof t !== "string");
      ids.push(t.id);
    }
    assert.strictEqual(tickets.create("p1", "Ana", "idea", "mais um", "texto", CONTEXT, 2000), "too_many_tickets");
    assert.ok(typeof tickets.create("p2", "Bia", "idea", "outro jogador", "texto", CONTEXT, 2000) !== "string");
    assert.ok(typeof tickets.markInProgress(ids[0] ?? "", 3000) !== "string");
    assert.strictEqual(tickets.openCount("p1"), 3, "em andamento ainda ocupa vaga");
    assert.ok(typeof tickets.close(ids[0] ?? "", "Corrigido!", "patara", 4000) !== "string");
    assert.strictEqual(tickets.openCount("p1"), 2);
    assert.ok(typeof tickets.create("p1", "Ana", "idea", "agora cabe", "texto", CONTEXT, 5000) !== "string");
  });

  it("fechado não muda mais; a resposta fica gravada com quem respondeu", () => {
    const t = tickets.create("p1", "Ana", "bug", "caiu", "o jogo fechou", CONTEXT, 1000);
    assert.ok(typeof t !== "string");
    const closed = tickets.close(t.id, "Obrigado, arrumado.", "Moder", 2000);
    assert.ok(typeof closed !== "string");
    assert.strictEqual(closed.status, "closed");
    assert.strictEqual(closed.reply, "Obrigado, arrumado.");
    assert.strictEqual(closed.staffName, "Moder");
    assert.strictEqual(tickets.close(t.id, "de novo", "Moder", 3000), "ticket_gone");
    assert.strictEqual(tickets.markInProgress(t.id, 3000), "ticket_gone");
    assert.strictEqual(tickets.markInProgress("nao-existe", 3000), "ticket_gone");
  });

  it("resposta não vista é entregue uma vez só", () => {
    const t = tickets.create("p1", "Ana", "bug", "caiu", "texto", CONTEXT, 1000);
    assert.ok(typeof t !== "string");
    tickets.close(t.id, "ok", "patara", 2000);
    assert.strictEqual(tickets.takeUnseen("p1").length, 1);
    assert.strictEqual(tickets.takeUnseen("p1").length, 0);
  });

  it("equipe vê abertos (mais velhos antes), depois em andamento, depois fechados; fechado some em 7 dias", () => {
    const a = tickets.create("p1", "Ana", "bug", "a", "t", CONTEXT, 1000);
    const b = tickets.create("p2", "Bia", "bug", "b", "t", CONTEXT, 2000);
    const c = tickets.create("p3", "Cid", "idea", "c", "t", CONTEXT, 3000);
    assert.ok(typeof a !== "string" && typeof b !== "string" && typeof c !== "string");
    tickets.markInProgress(a.id, 4000);
    tickets.close(b.id, "ok", "patara", 5000);
    assert.deepStrictEqual(tickets.all(6000).map((t) => t.title), ["c", "a", "b"]);
    assert.strictEqual(tickets.mine("p2", 5000 + CLOSED_VISIBLE_MS - 1).length, 1);
    assert.strictEqual(tickets.mine("p2", 5000 + CLOSED_VISIBLE_MS).length, 0);
    tickets.prune(5000 + CLOSED_VISIBLE_MS);
    assert.strictEqual(tickets.get(b.id), undefined);
  });

  it("lê do banco e recusa registro estranho", () => {
    const t = tickets.create("p1", "Ana", "idea", "ideia", "texto", CONTEXT, 1000);
    assert.ok(typeof t !== "string");
    assert.deepStrictEqual(readTicket(JSON.parse(JSON.stringify(t))), t);
    assert.strictEqual(readTicket({ ...t, kind: "outro" }), null);
    assert.strictEqual(readTicket(null), null);
  });
});
