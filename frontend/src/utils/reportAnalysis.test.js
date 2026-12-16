import assert from "node:assert/strict";
import { test } from "node:test";
import {
  amount, buildAnalysis, buildFutureInstallments, defaultAnalysisFilters,
  filterEntries, groupComparison, priorMonths, projectBalances
} from "./reportAnalysis.js";

const budget = { id: 1, label: "2026", meses: ["Outubro", "Novembro", "Dezembro"] };
const next = { id: 2, label: "2027", meses: ["Janeiro", "Fevereiro"] };
const cartoes = [{ id: 7, nome: "Principal", faturasFechadasPorOrcamento: { 2: ["Novembro"] }, faturasFechadas: ["Novembro"] }];
const categorias = [{ id: 1, nome: "Saúde" }, { id: 2, nome: "Educação" }];
const receitas = [{ id: 1, orcamentoId: 1, meses: ["Outubro", "Novembro"], descricao: "Consultoria", valor: 600, status: "Recebido" }];
const despesas = [
  { id: 2, orcamentoId: 1, mes: "Novembro", descricao: "Fatura do cartão Principal", valor: 120, status: "Pendente" },
  { id: 3, orcamentoId: 1, mes: "Novembro", descricao: "Fatura do cartão Antigo", valor: 50, status: "Pendente" },
  { id: 4, orcamentoId: 1, mes: "Novembro", descricao: "Curso", complemento: "João Maria", categoriaId: 2, valor: 75, status: "Pago", tipoRecorrencia: "PARCELADO" }
];
const lancamentosCartao = [
  { id: 5, orcamentoId: 1, cartaoId: 7, mesReferencia: "Novembro", descricao: "Consulta", complemento: "João Maria", categoriaId: 1, valor: 100, tipoRecorrencia: "PARCELADO" },
  { id: 6, orcamentoId: 1, cartaoId: 7, mesReferencia: "Novembro", descricao: "[CREDITO] Consulta", complemento: "João Maria", categoriaId: 1, valor: 10, tipoRecorrencia: "PARCELADO" },
  { id: 7, orcamentoId: 2, cartaoId: 7, mesReferencia: "Janeiro", descricao: "Curso", valor: 40, parcela: 2, totalParcelas: 3, tipoRecorrencia: "PARCELADO" }
];

const analysis = () => buildAnalysis({ budget, receitas, despesas, cartoes, lancamentosCartao, categorias });

test("caixa registra a fatura uma vez, categorias contabiliza sua composição e fechamento respeita o orçamento", () => {
  const { cash, spending, bills } = analysis();
  assert.deepEqual(cash.filter((row) => row.movimento === "receitas").map((row) => row.valor), [300, 300]);
  assert.equal(amount(cash.filter((row) => row.movimento === "despesas")), 245);
  assert.equal(amount(spending.filter((row) => row.movimento === "despesas")), 215);
  assert.equal(bills[0].consumo, 90);
  assert.equal(bills[0].diferenca, -30);
  assert.equal(bills[0].fechada, false);
  assert.equal(bills[0].status, "Pendente");
  assert.equal(spending.some((row) => row.categoria === "Fatura sem vínculo"), true);
});

test("filtros combinam campos antes de agregar e comparação preserva grupos exclusivos de um período", () => {
  const { spending } = analysis();
  const rows = filterEntries(spending, {
    ...defaultAnalysisFilters(), categorias: ["Saúde", "Educação"], tipos: ["Parcelado"],
    descricao: "consulta", complemento: "JOAO MARIA", status: "Pendente", cartoes: ["7"]
  });
  assert.equal(rows.length, 2);
  assert.equal(amount(rows), 90);
  assert.deepEqual(priorMonths(["Novembro"], budget.meses), ["Outubro"]);
  assert.deepEqual(priorMonths(["Novembro", "Dezembro"], budget.meses), []);
  const priorOnly = { ...rows[0], categoria: "Transporte", mes: "Outubro" };
  const groups = groupComparison(rows, [priorOnly], "categoria", ["Novembro"], ["Outubro"]);
  assert.equal(groups.find((group) => group.name === "Transporte").current.length, 0);
  assert.equal(groups.find((group) => group.name === "Saúde").previous.length, 0);
});

test("adiar fatura move a saída uma vez, preserva o saldo do horizonte e não altera a origem", () => {
  const { cash } = analysis();
  const bill = cash.find((row) => row.valor === 120);
  const months = ["Novembro", "Dezembro"];
  const base = projectBalances(months, 0, cash);
  const simulated = projectBalances(months, 0, cash, { id: bill.id, mes: "Dezembro" });
  assert.equal(simulated[0].saidas, base[0].saidas - 120);
  assert.equal(simulated[1].saidas, 120);
  assert.equal(simulated[1].final, base[1].final);
  assert.equal(bill.mes, "Novembro");
  assert.deepEqual(projectBalances(months, null, cash), []);
});

test("parcelas futuras atravessam orçamentos e exibem o mês estimado da última parcela", () => {
  const rows = buildFutureInstallments([budget, next], budget, "Dezembro", lancamentosCartao, cartoes, categorias);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].label, "Janeiro/2027");
  assert.equal(rows[0].termino, "Fevereiro/2027");
  assert.equal(rows[0].valor, 40);
});
