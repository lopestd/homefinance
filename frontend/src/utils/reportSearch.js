import { formatCurrency } from "./appUtils.js";

const MONEY_COLUMNS = new Set([
  "receitasPrevistas", "receitasRecebidas", "despesasPrevistas", "despesasPagas",
  "previstoMes", "saldoMes", "saldoAcumulado", "referencia", "realizado", "aberto",
  "limite", "fixo", "parcelado", "eventual", "creditos", "liquido"
]);

export const normalizeReportSearch = (value) => String(value ?? "")
  .normalize("NFD")
  .replace(/\p{Diacritic}/gu, "")
  .replace(/\s+/g, " ")
  .toLowerCase()
  .trim();

const getSearchTerms = (query) => (Array.isArray(query) ? query : [query])
  .map(normalizeReportSearch)
  .filter(Boolean);

export const filterReportRows = (rows, columns, query) => {
  const terms = getSearchTerms(query);
  if (!terms.length) return rows;
  return rows.filter((row) => columns.some(({ key }) => {
    const value = row[key];
    let displayed = value;
    if (MONEY_COLUMNS.has(key)) displayed = formatCurrency(value);
    if (key === "utilizacao" && value != null) {
      displayed = `${Number(value).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
    }
    return [displayed, value].some((item) => {
      const text = normalizeReportSearch(item);
      return terms.some((term) => text.includes(term));
    });
  }));
};

export const sumReportFields = (rows, fields) => Object.fromEntries(fields.map((field) => [
  field,
  Math.round(rows.reduce((total, row) => total + (Number(row[field]) || 0), 0) * 100) / 100
]));

// Os grupos podem reunir lançamentos com complementos diferentes. Quando o
// grupo não corresponde diretamente, pesquisa cada complemento e mantém apenas
// os lançamentos encontrados, para que valores e detalhamento sejam parciais.
export const filterGroupedReportRows = (rows, columns, query) => {
  const terms = getSearchTerms(query);
  if (!terms.length) return rows;

  return rows.flatMap((row) => {
    if (filterReportRows([row], columns, query).length) return [row];
    const lancamentos = (row.lancamentos || []).filter((item) =>
      item.complemento && item.complemento !== "-" && terms.some((term) => normalizeReportSearch(item.complemento).includes(term))
    );
    if (!lancamentos.length) return [];

    const valores = sumReportFields(lancamentos, ["referencia", "realizado", "aberto"]);
    const distinct = (field) => [...new Set(lancamentos.map((item) => item[field]).filter(Boolean))].sort().join(" / ");
    return [{
      ...row,
      ...valores,
      lancamentos,
      quantidade: lancamentos.reduce((total, item) => total + (item.quantidade || 1), 0),
      origem: distinct("origem"),
      tipoGasto: distinct("tipoGasto"),
      naoConciliadas: lancamentos.filter((item) => item.conciliacao === "NAO_CONCILIADA").length,
      ...(Object.hasOwn(row, "descricoes") ? { descricoes: new Set(lancamentos.map((item) => item.descricao)).size } : {})
    }];
  });
};
