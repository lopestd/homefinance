import { test } from "node:test";
import assert from "node:assert/strict";
import { filterGroupedReportRows, filterReportRows, sumReportFields } from "./reportSearch.js";

const rows = [
  { categoria: "Alimentação", descricao: "Mercado", referencia: 1234.56, realizado: 1000, aberto: 234.56, quantidade: 2 },
  { categoria: "Transporte", descricao: "Ônibus", referencia: 50, realizado: 0, aberto: 50, quantidade: 0 }
];
const columns = ["categoria", "descricao", "referencia", "realizado", "aberto", "quantidade"].map((key) => ({ key }));

test("pesquisa em qualquer coluna sem diferenciar acentos e maiúsculas", () => {
  assert.deepEqual(filterReportRows(rows, columns, "ALIMENTACAO"), [rows[0]]);
  assert.deepEqual(filterReportRows(rows, columns, "onibus"), [rows[1]]);
  assert.deepEqual(filterReportRows(rows, columns, "1.234,56"), [rows[0]]);
  assert.deepEqual(filterReportRows(rows, [{ key: "quantidade" }], "0"), [rows[1]]);
  assert.deepEqual(filterReportRows(rows, columns, "não existe"), []);
  assert.deepEqual(filterReportRows(rows, columns, " "), rows);
});

test("totais correspondem apenas às linhas exibidas", () => {
  const fields = ["referencia", "realizado", "aberto"];
  assert.deepEqual(sumReportFields(filterReportRows(rows, columns, "mercado"), fields), {
    referencia: 1234.56, realizado: 1000, aberto: 234.56
  });
  assert.deepEqual(sumReportFields(filterReportRows(rows, columns, "não existe"), fields), {
    referencia: 0, realizado: 0, aberto: 0
  });
  assert.deepEqual(sumReportFields(filterReportRows(rows, columns, ""), fields), {
    referencia: 1284.56, realizado: 1000, aberto: 284.56
  });
});

test("pesquisa percentual como exibido na tabela de cartões", () => {
  const cartoes = [{ cartao: "Principal", utilizacao: 12.5 }, { cartao: "Reserva", utilizacao: 0 }];
  assert.deepEqual(filterReportRows(cartoes, [{ key: "cartao" }, { key: "utilizacao" }], "12,5%"), [cartoes[0]]);
});

test("retorna itens que correspondem a qualquer termo em qualquer coluna", () => {
  assert.deepEqual(filterReportRows(rows, columns, ["MERCADO", "onibus"]), rows);
  assert.deepEqual(filterReportRows(rows, columns, ["inexistente", "ALIMENTACAO"]), [rows[0]]);
  assert.deepEqual(filterReportRows(rows, columns, ["  mercado  ", "  onibus  "]), rows);
  assert.deepEqual(filterReportRows([{ descricao: "João Maria" }, { descricao: "João Silva" }], [{ key: "descricao" }], ["joao maria"]), [{ descricao: "João Maria" }]);
});

test("complemento filtra os lançamentos do grupo e recalcula valores e detalhe", () => {
  const lancamentos = [
    { descricao: "Mercado", complemento: "José", origem: "Despesa", tipoGasto: "Eventual", referencia: 100, realizado: 100, aberto: 0 },
    { descricao: "Mercado", complemento: "Maria", origem: "Cartao", tipoGasto: "Fixo", referencia: 50, realizado: 0, aberto: 50 }
  ];
  const grupo = { categoria: "Alimentação", descricao: "Mercado", referencia: 150, realizado: 100, aberto: 50, quantidade: 2, lancamentos };
  const result = filterGroupedReportRows([grupo], columns, "JOSE");
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].lancamentos, [lancamentos[0]]);
  assert.deepEqual(sumReportFields(result, ["referencia", "realizado", "aberto"]), { referencia: 100, realizado: 100, aberto: 0 });
  assert.equal(result[0].quantidade, 1);
  assert.equal(result[0].origem, "Despesa");
  const varios = filterGroupedReportRows([grupo], columns, ["JOSE", "maria", "inexistente"]);
  assert.deepEqual(varios[0].lancamentos, lancamentos);
  assert.deepEqual(sumReportFields(varios, ["referencia", "realizado", "aberto"]), { referencia: 150, realizado: 100, aberto: 50 });
  assert.deepEqual(filterGroupedReportRows([grupo], columns, ["mercado", "maria"]), [grupo]);
  assert.deepEqual(filterGroupedReportRows([grupo], columns, "mercado"), [grupo]);
  assert.deepEqual(filterGroupedReportRows([grupo], columns, "inexistente"), []);
});
