import { createHash } from "node:crypto";

import { PREMIUM_PRODUCTS, getPremiumProduct, isProductReleased, type PremiumProduct, type PremiumProductId } from "./premium.js";

/**
 * Vitrine da Loja premium ([JOGO-27]): 1 **banner semanal** com {@link BANNER_DISCOUNT}% (troca segunda-feira 00:00 de
 * Brasília) e {@link DAILY_OFFERS} **ofertas diárias** de 15% a 30% (trocam todo dia 00:00 de Brasília). Iguais para
 * todos, sem guardar nada: o sorteio é um hash da data com o id do produto (o menor ganha). Qualquer produto lançado
 * pode entrar (inclusive VIP, Poder e conveniência), sem limite de compras na oferta.
 *
 * Produto novo no catálogo só entra no sorteio do dia/semana seguinte ao `listedSince` dele, então não muda as ofertas
 * que já estão no ar. Brasília é UTC−3 fixo (sem horário de verão desde 2019).
 */

/** Fuso de Brasília em relação ao UTC, em ms (UTC−3 fixo). */
export const BRT_OFFSET_MS = -3 * 60 * 60 * 1000;
/** Um dia, em ms. */
const DAY_MS = 24 * 60 * 60 * 1000;
/** Desconto do banner semanal, em %. */
export const BANNER_DISCOUNT = 20;
/** Descontos possíveis das ofertas diárias, em % (sorteado por oferta). */
export const DAILY_DISCOUNTS: readonly number[] = [15, 20, 25, 30];
/** Quantas ofertas diárias. */
export const DAILY_OFFERS = 3;

/** Uma oferta da Vitrine. */
export interface Offer {
  readonly productId: PremiumProductId;
  /** Desconto, em %. */
  readonly discount: number;
  /** Quando a oferta acaba (ms, UTC): a próxima virada de dia (diária) ou de semana (banner). */
  readonly endsAtMs: number;
}

/** A Vitrine num instante. `banner` = `null` só se não houver produto nenhum. */
export interface Showcase {
  readonly banner: Offer | null;
  readonly daily: readonly Offer[];
}

/** Número do dia em Brasília (dias desde 1970-01-01 no horário de Brasília). */
function brtDayIndex(nowMs: number): number {
  return Math.floor((nowMs + BRT_OFFSET_MS) / DAY_MS);
}

/** Data `AAAA-MM-DD` do dia número [dayIndex] (dias desde 1970-01-01). */
function dayString(dayIndex: number): string {
  return new Date(dayIndex * DAY_MS).toISOString().slice(0, 10);
}

/** Instante (ms, UTC) em que começa o dia de Brasília número [dayIndex]. */
function brtDayStartMs(dayIndex: number): number {
  return dayIndex * DAY_MS - BRT_OFFSET_MS;
}

/** Número do dia de Brasília em que começa a semana (segunda-feira) de [nowMs]. 1970-01-01 foi quinta-feira. */
function brtWeekStartDay(nowMs: number): number {
  const day: number = brtDayIndex(nowMs);
  return Math.floor((day + 3) / 7) * 7 - 3;
}

/** Dia de Brasília (`AAAA-MM-DD`) de [nowMs]. */
export function dayKey(nowMs: number): string {
  return dayString(brtDayIndex(nowMs));
}

/** Segunda-feira (`AAAA-MM-DD`, Brasília) da semana de [nowMs]. */
export function weekKey(nowMs: number): string {
  return dayString(brtWeekStartDay(nowMs));
}

/** Próxima virada de dia de Brasília depois de [nowMs] (ms, UTC). */
export function nextDayStartMs(nowMs: number): number {
  return brtDayStartMs(brtDayIndex(nowMs) + 1);
}

/** Próxima segunda-feira 00:00 de Brasília depois de [nowMs] (ms, UTC). */
export function nextWeekStartMs(nowMs: number): number {
  return brtDayStartMs(brtWeekStartDay(nowMs) + 7);
}

/** Número do sorteio de [productId] no período [key] (determinístico; o menor ganha). */
function offerHash(key: string, productId: string): number {
  return parseInt(createHash("sha256").update(`${key}:${productId}`).digest("hex").slice(0, 12), 16);
}

/** Produtos que podem ir à Vitrine no período que começa no dia [startDay] (`AAAA-MM-DD`): lançados e já na Loja. */
function eligible(startDay: string): PremiumProduct[] {
  return PREMIUM_PRODUCTS.filter((product) => isProductReleased(product) && product.listedSince < startDay);
}

/** Ordena [products] pelo sorteio do período [key]. */
function draw(products: readonly PremiumProduct[], key: string): PremiumProduct[] {
  return [...products].sort((a, b) => offerHash(key, a.id) - offerHash(key, b.id) || a.id.localeCompare(b.id));
}

/** A Vitrine no instante [nowMs]: banner da semana e as ofertas do dia (que não repetem o banner). */
export function showcaseAt(nowMs: number): Showcase {
  const week: string = weekKey(nowMs);
  const day: string = dayKey(nowMs);
  const bannerProduct: PremiumProduct | undefined = draw(eligible(week), `week:${week}`)[0];
  const banner: Offer | null =
    bannerProduct === undefined ? null : { productId: bannerProduct.id, discount: BANNER_DISCOUNT, endsAtMs: nextWeekStartMs(nowMs) };
  const dayEnd: number = nextDayStartMs(nowMs);
  const daily: Offer[] = draw(
    eligible(day).filter((product) => product.id !== bannerProduct?.id),
    `day:${day}`,
  )
    .slice(0, DAILY_OFFERS)
    .map((product) => ({
      productId: product.id,
      discount: DAILY_DISCOUNTS[offerHash(`discount:${day}`, product.id) % DAILY_DISCOUNTS.length] ?? DAILY_DISCOUNTS[0] ?? 0,
      endsAtMs: dayEnd,
    }));
  return { banner, daily };
}

/** Desconto (%) de [productId] em [nowMs]: o maior entre banner e ofertas do dia; 0 = fora da Vitrine. */
export function discountOf(productId: string, nowMs: number): number {
  const showcase: Showcase = showcaseAt(nowMs);
  const offers: Offer[] = [...(showcase.banner === null ? [] : [showcase.banner]), ...showcase.daily];
  return offers.filter((offer) => offer.productId === productId).reduce((best, offer) => Math.max(best, offer.discount), 0);
}

/** Preço com desconto: [base] × (100 − [discount])%, arredondado para baixo. */
export function discounted(base: number, discount: number): number {
  return Math.floor((base * (100 - discount)) / 100);
}

/** Preço de [productId] em [nowMs], em Diamantes (com o desconto da Vitrine); `null` = produto não existe. */
export function priceOf(productId: string, nowMs: number): number | null {
  const product: PremiumProduct | undefined = getPremiumProduct(productId);
  return product === undefined ? null : discounted(product.price, discountOf(productId, nowMs));
}
