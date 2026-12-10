import assert from "assert";

import { PREMIUM_PRODUCTS, getPremiumProduct } from "../src/premium/premium.js";
import {
  BANNER_DISCOUNT,
  DAILY_DISCOUNTS,
  DAILY_OFFERS,
  dayKey,
  discountOf,
  discounted,
  nextDayStartMs,
  nextWeekStartMs,
  priceOf,
  showcaseAt,
  weekKey,
} from "../src/premium/showcase.js";

/** Vitrine da Loja premium ([JOGO-27]): rotação por data em Brasília (UTC−3). */

/** Instante UTC de [iso]. */
const at = (iso: string): number => Date.parse(iso);

describe("Vitrine da Loja premium", () => {
  it("mesmo instante = mesma vitrine: 1 banner com 20% e 3 diárias distintas com 15–30%", () => {
    const now: number = at("2026-12-20T15:00:00Z");
    const a = showcaseAt(now);
    assert.deepStrictEqual(showcaseAt(now), a);
    assert.ok(a.banner !== null);
    assert.strictEqual(a.banner.discount, BANNER_DISCOUNT);
    assert.strictEqual(a.daily.length, DAILY_OFFERS);
    const ids: string[] = [a.banner.productId, ...a.daily.map((o) => o.productId)];
    assert.strictEqual(new Set(ids).size, ids.length, "não repete produto (nem o banner)");
    for (const offer of a.daily) assert.ok(DAILY_DISCOUNTS.includes(offer.discount), String(offer.discount));
  });

  it("virada do dia às 03:00 UTC (00:00 de Brasília): diárias mudam, banner fica", () => {
    const before: number = at("2026-12-23T02:59:59Z");
    const after: number = at("2026-12-23T03:00:00Z");
    assert.strictEqual(dayKey(before), "2026-12-22");
    assert.strictEqual(dayKey(after), "2026-12-23");
    assert.deepStrictEqual(showcaseAt(before).banner?.productId, showcaseAt(after).banner?.productId);
    const days: string[] = ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"].map((d) => JSON.stringify(showcaseAt(at(`${d}T12:00:00Z`)).daily));
    assert.ok(new Set(days).size > 1, "as ofertas trocam de um dia para o outro");
  });

  it("virada da semana na segunda-feira 00:00 de Brasília", () => {
    assert.strictEqual(weekKey(at("2026-12-21T02:59:59Z")), "2026-12-14", "domingo 23:59 em Brasília");
    assert.strictEqual(weekKey(at("2026-12-21T03:00:00Z")), "2026-12-21", "segunda 00:00 em Brasília");
    const weeks: string[] = ["2026-12-16", "2026-12-23", "2026-12-30", "2027-01-06", "2027-01-13"].map((d) => showcaseAt(at(`${d}T12:00:00Z`)).banner?.productId ?? "");
    assert.ok(new Set(weeks).size > 1, "o banner troca de uma semana para a outra");
  });

  it("produto que entrou na Loja hoje não entra no sorteio de hoje", () => {
    // Na semana do lançamento do remake (2026-12-07), os produtos novos (2026-12-10) ainda não valem para o banner.
    const now: number = at("2026-12-10T12:00:00Z");
    const newIds: Set<string> = new Set(PREMIUM_PRODUCTS.filter((p) => p.listedSince === "2026-12-10").map((p) => p.id));
    const show = showcaseAt(now);
    assert.ok(show.banner !== null && !newIds.has(show.banner.productId));
    for (const offer of show.daily) assert.ok(!newIds.has(offer.productId), offer.productId);
  });

  it("fim das ofertas = próxima virada", () => {
    const now: number = at("2026-12-23T10:00:00Z");
    const show = showcaseAt(now);
    assert.strictEqual(nextDayStartMs(now), at("2026-12-24T03:00:00Z"));
    assert.strictEqual(nextWeekStartMs(now), at("2026-12-28T03:00:00Z"));
    for (const offer of show.daily) assert.strictEqual(offer.endsAtMs, nextDayStartMs(now));
    assert.strictEqual(show.banner?.endsAtMs, nextWeekStartMs(now));
  });

  it("preço: desconto arredonda para baixo; fora da vitrine custa o cheio", () => {
    assert.strictEqual(discounted(250, 15), 212);
    assert.strictEqual(discounted(300, 20), 240);
    const now: number = at("2026-12-23T10:00:00Z");
    const banner = showcaseAt(now).banner;
    assert.ok(banner !== null);
    const base: number = getPremiumProduct(banner.productId)?.price ?? 0;
    assert.strictEqual(priceOf(banner.productId, now), discounted(base, 20));
    const outside = PREMIUM_PRODUCTS.find((p) => discountOf(p.id, now) === 0);
    assert.ok(outside !== undefined);
    assert.strictEqual(priceOf(outside.id, now), outside.price);
    assert.strictEqual(priceOf("nao_existe", now), null);
  });
});
