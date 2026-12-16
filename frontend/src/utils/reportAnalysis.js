import { formatCurrency, MONTHS_ORDER } from "./appUtils.js";
import { normalizeReportSearch } from "./reportSearch.js";

const BILL_PREFIX = /^(?:pagamento da )?fatura (?:do )?cartao /;
const TYPES = { FIXO: "Fixo", EVENTUAL: "Eventual", PARCELADO: "Parcelado" };

export const monthLabel = (month, year) => year ? `${month}/${year}` : month;
export const amount = (rows) => rows.reduce((total, row) => total + row.valor, 0);
export const cents = (value) => Math.round(value * 100);

export const defaultAnalysisFilters = (movimento = "despesas") => ({
  movimento, categorias: [], tipos: [], cartoes: [],
  status: "", origem: "", descricao: "", complemento: "", minimo: "", maximo: ""
});

export function periodLabel(months) {
  if (!months.length) return "Sem período";
  return months.length === 1 ? months[0] : `${months[0]} a ${months.at(-1)}`;
}

export function signedMoney(value) {
  return `${cents(value) > 0 ? "+" : ""}${formatCurrency(value)}`;
}

export function budgetMonths(budget) {
  return MONTHS_ORDER.filter((month) => budget?.meses?.includes(month));
}

export function budgetYear(budget) {
  const year = Number(budget?.label);
  return Number.isInteger(year) && year >= 1000 && year <= 9999 ? year : null;
}

function recordMonths(record, months) {
  const source = record.meses?.length ? record.meses : [record.mesReferencia || record.mes];
  return months.filter((month) => source.includes(month));
}

export function priorMonths(months, available) {
  if (!months.length) return [];
  const first = MONTHS_ORDER.indexOf(months[0]);
  const last = MONTHS_ORDER.indexOf(months.at(-1));
  const span = last - first + 1;
  const prior = months.map((month) => MONTHS_ORDER[MONTHS_ORDER.indexOf(month) - span]);
  return prior.every((month) => available.includes(month)) ? prior : [];
}

function entry(record, month, valor, origem, categories) {
  return {
    id: JSON.stringify([record.orcamentoId, origem, record.id, month]),
    mes: month,
    valor,
    origem,
    categoria: record.categoria && record.categoria !== "—"
      ? record.categoria
      : categories.get(String(record.categoriaId)) || "Sem categoria",
    descricao: String(record.descricao || "").replace(/^\[CREDITO\]\s*/, "").trim() || "Sem descrição",
    complemento: record.complemento || "",
    tipo: TYPES[record.tipoRecorrencia] || "Eventual",
    status: record.status || "Sem confirmação",
    data: record.data
  };
}

function scopedTo(records, budget) {
  return budget ? records.filter((record) => String(record.orcamentoId) === String(budget.id)) : [];
}

function cashEntries(records, months, income, categories) {
  return records.flatMap((record) => {
    const occurrences = recordMonths(record, months);
    if (!occurrences.length) return [];
    const value = (Number(record.valor) || 0) / occurrences.length;
    const bill = !income && BILL_PREFIX.test(normalizeReportSearch(record.descricao));
    return occurrences.map((month) => ({
      ...entry(record, month, value, income ? "Receita" : bill ? "Fatura" : "Despesa direta", categories),
      movimento: income ? "receitas" : "despesas",
      realizado: record.status === (income ? "Recebido" : "Pago"),
      pendente: record.status === "Pendente"
    }));
  });
}

function cardEntries(purchases, budget, cards, categories) {
  const months = budgetMonths(budget);
  return purchases.flatMap((record) => {
    const cardId = String(record.cartaoId);
    const credit = Number(record.valor) < 0 || String(record.descricao || "").startsWith("[CREDITO]");
    const value = Math.abs(Number(record.valor) || 0) * (credit ? -1 : 1);
    return recordMonths(record, months).map((month) => ({
      ...entry(record, month, value, "Cartão", categories),
      movimento: "despesas",
      cardId,
      cartao: cards.get(cardId)?.nome || `Cartão ${cardId}`,
      parcela: Number(record.parcela),
      totalParcelas: Number(record.totalParcelas)
    }));
  });
}

const billKey = (cardId, month) => JSON.stringify([String(cardId), month]);

function addToGroup(map, key, row) {
  const group = map.get(key);
  if (group) group.push(row);
  else map.set(key, [row]);
}

export function buildAnalysis({ budget, receitas, despesas, cartoes, lancamentosCartao, categorias }) {
  const months = budgetMonths(budget);
  const cards = new Map(cartoes.map((card) => [String(card.id), card]));
  const names = new Map();
  for (const [id, card] of cards) addToGroup(names, normalizeReportSearch(card.nome), id);
  const categories = new Map(categorias.map((category) => [String(category.id), category.nome]));
  const income = cashEntries(scopedTo(receitas, budget), months, true, categories);
  const expenses = cashEntries(scopedTo(despesas, budget), months, false, categories);
  const billsByCard = new Map();
  const unlinked = [];
  const direct = [];
  for (const expense of expenses) {
    if (expense.origem !== "Fatura") {
      direct.push(expense);
      continue;
    }
    const name = normalizeReportSearch(expense.descricao).replace(BILL_PREFIX, "");
    const matches = names.get(name);
    if (matches?.length === 1) addToGroup(billsByCard, billKey(matches[0], expense.mes), expense);
    else unlinked.push({ ...expense, categoria: "Fatura sem vínculo" });
  }

  const purchasesByCard = new Map();
  for (const purchase of cardEntries(scopedTo(lancamentosCartao, budget), budget, cards, categories)) {
    addToGroup(purchasesByCard, billKey(purchase.cardId, purchase.mes), purchase);
  }

  const billKeys = new Set([...billsByCard.keys(), ...purchasesByCard.keys()]);
  for (const [id, card] of cards) {
    for (const month of card.faturasFechadasPorOrcamento?.[String(budget?.id)] ?? []) {
      if (months.includes(month)) billKeys.add(billKey(id, month));
    }
  }
  const bills = [];
  const spending = [...direct, ...unlinked];
  for (const key of billKeys) {
    const [cardId, month] = JSON.parse(key);
    const card = cards.get(cardId);
    const recorded = billsByCard.get(key) ?? [];
    const purchases = purchasesByCard.get(key) ?? [];
    const closed = card?.faturasFechadasPorOrcamento?.[String(budget?.id)]?.includes(month) ?? false;
    const status = recorded.length === 1 ? recorded[0].status : "Sem confirmação";
    const cardName = card?.nome || purchases[0]?.cartao || `Cartão ${cardId}`;
    const items = purchases.map((row) => ({ ...row, status, realizado: status === "Pago" }));
    const spendingItems = items.length ? items : recorded.map((row) => ({
      ...row, cardId, cartao: cardName, categoria: "Fatura sem composição"
    }));
    spending.push(...spendingItems);
    const recordedValue = recorded.length ? amount(recorded) : null;
    const consumption = amount(items);
    const limit = Number(card?.limitesMensais?.[String(budget?.id)]?.[month] ?? card?.limitesMensais?.[month]);
    bills.push({
      id: key,
      mes: month,
      cardId,
      cartao: cardName,
      fechada: closed,
      status,
      items,
      recorded,
      valor: recordedValue,
      consumo: consumption,
      diferenca: recordedValue !== null && items.length ? consumption - recordedValue : null,
      limite: limit > 0 ? limit : null
    });
  }

  return {
    cash: [...income, ...expenses],
    spending: [...income, ...spending],
    bills: bills.sort((a, b) => MONTHS_ORDER.indexOf(a.mes) - MONTHS_ORDER.indexOf(b.mes) || a.cartao.localeCompare(b.cartao)),
    unlinked
  };
}

export function buildFutureInstallments(budgets, selectedBudget, lastMonth, records, cartoes, categorias) {
  const year = budgetYear(selectedBudget);
  if (!year || !lastMonth) return [];
  const cutoff = year * 12 + MONTHS_ORDER.indexOf(lastMonth);
  const cards = new Map(cartoes.map((card) => [String(card.id), card]));
  const categories = new Map(categorias.map((category) => [String(category.id), category.nome]));
  const installments = records.filter((row) => row.tipoRecorrencia === "PARCELADO");
  return budgets.flatMap((budget) => {
    const budgetCalendarYear = budgetYear(budget);
    if (!budgetCalendarYear || budgetCalendarYear < year) return [];
    return cardEntries(scopedTo(installments, budget), budget, cards, categories)
      .map((row) => {
        const ordinal = budgetCalendarYear * 12 + MONTHS_ORDER.indexOf(row.mes);
        const remaining = row.parcela > 0 && row.totalParcelas >= row.parcela ? row.totalParcelas - row.parcela : null;
        const last = remaining === null ? null : ordinal + remaining;
        return {
          ...row, ordinal, label: monthLabel(row.mes, budgetCalendarYear),
          termino: last === null ? null : monthLabel(MONTHS_ORDER[last % 12], Math.floor(last / 12))
        };
      })
      .filter((row) => row.ordinal > cutoff && row.valor > 0);
  }).sort((a, b) => a.ordinal - b.ordinal || a.cartao.localeCompare(b.cartao));
}

export function filterEntries(rows, filters) {
  const description = normalizeReportSearch(filters.descricao);
  const note = normalizeReportSearch(filters.complemento);
  return rows.filter((row) =>
    row.movimento === filters.movimento &&
    (!filters.categorias.length || filters.categorias.includes(row.categoria)) &&
    (!filters.tipos.length || filters.tipos.includes(row.tipo)) &&
    (!filters.status || filters.status === row.status) &&
    (filters.movimento === "receitas" || (
      (!filters.origem || filters.origem === row.origem) &&
      (!filters.cartoes.length || filters.cartoes.includes(row.cardId))
    )) &&
    (!description || normalizeReportSearch(row.descricao).includes(description)) &&
    (!note || normalizeReportSearch(row.complemento).includes(note)) &&
    (filters.minimo === "" || row.valor >= Number(filters.minimo)) &&
    (filters.maximo === "" || row.valor <= Number(filters.maximo))
  );
}

export function groupComparison(current, previous, groupBy, currentMonths, previousMonths) {
  const map = new Map();
  const add = (row, period, months) => {
    const key = groupBy === "mes" ? months.indexOf(row.mes) : row[groupBy];
    if (!map.has(key)) {
      const mes = groupBy === "mes";
      map.set(key, {
        key,
        name: mes ? currentMonths[key] : key,
        priorName: mes ? previousMonths[key] : null,
        current: [], previous: []
      });
    }
    map.get(key)[period].push(row);
  };
  current.forEach((row) => add(row, "current", currentMonths));
  previous.forEach((row) => add(row, "previous", previousMonths));
  return [...map.values()].sort((a, b) => groupBy === "mes"
    ? a.key - b.key
    : Math.abs(amount(b.current) || amount(b.previous)) - Math.abs(amount(a.current) || amount(a.previous)));
}

export function projectBalances(months, opening, cash, scenario) {
  if (!Number.isFinite(opening)) return [];
  const moved = cash.find((entry) => entry.id === scenario?.id && entry.pendente);
  const destination = months.indexOf(scenario?.mes);
  const canMove = moved && months.includes(moved.mes) && destination > months.indexOf(moved.mes);
  let balance = opening;
  return months.map((month) => {
    const rows = cash.filter((row) => row.mes === month && (!canMove || row.id !== moved.id));
    if (canMove && month === scenario.mes) rows.push({ ...moved, mes: month, simulado: true });
    const entries = amount(rows.filter((row) => row.movimento === "receitas"));
    const expenses = amount(rows.filter((row) => row.movimento === "despesas"));
    const inicial = balance;
    balance += entries - expenses;
    return { mes: month, inicial, entradas: entries, saidas: expenses, final: balance, rows };
  });
}
