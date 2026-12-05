import test from 'node:test';
import assert from 'node:assert/strict';
import { assessOffer } from '../../src/policy.js';

const cases = [
  ['preço cheio', 190000, null, 190000, {}, 'escalate_human'],
  ['acima do anúncio', 190000, 175000, 200000, {}, 'escalate_human'],
  ['risco acima de 0,6', 190000, 175000, 180000, { buyerRisk: 0.61 }, 'escalate_human'],
  ['risco igual a 0,6', 190000, 175000, 180000, { buyerRisk: 0.6 }, 'counter', 184000],
  ['sem desconto configurado', 190000, null, 180000, {}, 'escalate_human'],
  ['desconto padrão de 10%', 190000, null, 160000, { defaultDiscountPercent: 10 }, 'counter', 172000],
  ['limite calculado pelo desconto padrão', 190000, null, 100000, { defaultDiscountPercent: 10 }, 'counter', 171000],
  ['desconto padrão explícito de zero', 190000, null, 185000, { defaultDiscountPercent: 0 }, 'decline'],
  ['abaixo do piso explícito', 190000, 175000, 174999, { defaultDiscountPercent: 20 }, 'decline'],
  ['oferta igual ao piso protegido', 190000, 175000, 175000, {}, 'counter', 181000],
  ['arredondamento coincidiria com o piso protegido', 190000, 189000, 189000, {}, 'counter', 190000],
  ['arredondamento não melhora a oferta', 190000, 175000, 189000, {}, 'accept'],
  ['contraproposta limitada pelo preço público', 189990, 175000, 189950, {}, 'counter', 189990],
  ['valor inválido', 190000, 175000, -100, {}, 'decline'],
];

for (const [name, priceCents, floor, offered, options, decision, counterAmountCents] of cases) {
  test(name, () => {
    const result = assessOffer({ priceCents }, offered, floor, options);
    assert.equal(result.decision, decision);
    assert.equal(result.counterAmountCents, counterAmountCents);
    assert.equal(Object.hasOwn(result, 'minPriceCents'), false);
  });
}
