import { useState } from "react";
import { formatCurrency } from "../../utils/appUtils";
import { amount, cents, defaultAnalysisFilters, filterEntries, groupComparison, monthLabel, periodLabel, signedMoney } from "../../utils/reportAnalysis";
import { ChoiceButtons, Detail, EntryList, Stats } from "./ReportAnalysisViews";

const GROUP_OPTIONS = [["categoria", "Categoria"], ["descricao", "Descrição"], ["tipo", "Tipo"], ["mes", "Mês"]];
const MOVEMENT_OPTIONS = [["despesas", "Despesas"], ["receitas", "Receitas"]];

function CheckOptions({ label, choices, selected, onChange }) {
  return (
    <fieldset className="analysis-checks">
      <legend>{label}</legend>
      {choices.length === 0 && <p className="analysis-muted">Sem opções neste período.</p>}
      {choices.map(([value, name]) => (
        <label key={value}>
          <input type="checkbox" checked={selected.includes(value)} onChange={(event) => onChange(
            event.target.checked ? [...selected, value] : selected.filter((item) => item !== value)
          )} />
          <span>{name}</span>
        </label>
      ))}
    </fieldset>
  );
}

function CategoryFilterForm({ filters, setFilters, options, cardOptions, close }) {
  const [draft, setDraft] = useState(filters);
  const [error, setError] = useState("");
  const expense = filters.movimento === "despesas";
  const set = (key, value) => setDraft((old) => ({ ...old, [key]: value }));
  const apply = (event) => {
    event.preventDefault();
    if (draft.minimo !== "" && draft.maximo !== "" && Number(draft.minimo) > Number(draft.maximo)) {
      setError("O valor máximo deve ser maior ou igual ao mínimo.");
      return;
    }
    setFilters(draft);
    close();
  };
  return (
    <form className="analysis-filter-form" onSubmit={apply}>
      <div className="analysis-fields">
        <label>Descrição<input type="search" value={draft.descricao} onChange={(event) => set("descricao", event.target.value)} /></label>
        <label>Complemento<input type="search" value={draft.complemento} onChange={(event) => set("complemento", event.target.value)} /></label>
        <label>Situação
          <select value={draft.status} onChange={(event) => set("status", event.target.value)}>
            <option value="">Todas</option>
            <option>{expense ? "Pago" : "Recebido"}</option>
            <option>Pendente</option>
            {expense && <option>Sem confirmação</option>}
          </select>
        </label>
        {expense && (
          <label>Origem
            <select value={draft.origem} onChange={(event) => set("origem", event.target.value)}>
              <option value="">Todas</option>
              <option>Despesa direta</option><option>Cartão</option><option>Fatura</option>
            </select>
          </label>
        )}
        <label>Valor mínimo (R$)<input type="number" step="0.01" inputMode="decimal" value={draft.minimo} onChange={(event) => set("minimo", event.target.value)} /></label>
        <label>Valor máximo (R$)<input type="number" step="0.01" inputMode="decimal" value={draft.maximo} onChange={(event) => set("maximo", event.target.value)} /></label>
      </div>
      <div className="analysis-fields">
        <CheckOptions label="Categorias" choices={options} selected={draft.categorias} onChange={(values) => set("categorias", values)} />
        <CheckOptions label="Tipos de lançamento" choices={["Fixo", "Eventual", "Parcelado"].map((value) => [value, value])} selected={draft.tipos} onChange={(values) => set("tipos", values)} />
        {expense && <CheckOptions label="Cartões" choices={cardOptions} selected={draft.cartoes} onChange={(values) => set("cartoes", values)} />}
      </div>
      {error && <p role="alert" className="analysis-warning">{error}</p>}
      <div className="analysis-actions">
        <button type="submit">Aplicar filtros</button>
        <button type="button" onClick={() => { setDraft(defaultAnalysisFilters(filters.movimento)); setError(""); }}>Limpar seleção</button>
      </div>
    </form>
  );
}

function filterLabels(filters, cards) {
  const labels = [];
  for (const [field, title] of [["categorias", "Categoria"], ["tipos", "Tipo"], ["cartoes", "Cartão"]]) {
    filters[field].forEach((value) => labels.push({ field, value, label: `${title}: ${field === "cartoes" ? cards.get(value) ?? value : value}` }));
  }
  for (const [field, title] of [["status", "Situação"], ["origem", "Origem"], ["descricao", "Descrição"], ["complemento", "Complemento"], ["minimo", "Mínimo"], ["maximo", "Máximo"]]) {
    if (filters[field] !== "") labels.push({ field, label: `${title}: ${filters[field]}` });
  }
  return labels;
}

export function CategoryAnalysis({
  rows, months, previousMonths, filters, setFilters, groupBy, setGroupBy, compare, setCompare, scope, clearScope, back, includesOpenMonth
}) {
  const [open, setOpen] = useState(false);
  const [showTransactions, setShowTransactions] = useState(false);
  const activeMonths = scope ? months.filter((month) => month === scope.mes) : months;
  const comparison = !scope && compare && previousMonths.length > 0;
  const availableRows = rows.filter((row) => row.movimento === filters.movimento && (months.includes(row.mes) || previousMonths.includes(row.mes)));
  const cards = new Map(availableRows.filter((row) => row.cardId).map((row) => [row.cardId, row.cartao]));
  const options = [...new Set(availableRows.map((row) => row.categoria))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const labels = filterLabels(filters, cards);
  const filtered = filterEntries(availableRows, filters);
  const current = filtered.filter((row) => activeMonths.includes(row.mes));
  const previous = comparison ? filtered.filter((row) => previousMonths.includes(row.mes)) : [];
  const groups = groupComparison(current, previous, groupBy, activeMonths, comparison ? previousMonths : []);
  const largestGroup = groups.reduce((maximum, group) => Math.max(maximum, Math.abs(amount(group.current)), Math.abs(amount(group.previous))), 0);
  const realized = amount(current.filter((row) => row.realizado));
  const pending = amount(current.filter((row) => row.status === "Pendente"));
  const unknown = current.filter((row) => row.status === "Sem confirmação");
  const expense = filters.movimento === "despesas";

  return (
    <section className="panel analysis-panel">
      <div className="analysis-heading analysis-heading--with-controls">
        <div>
          <h3>Análise por categorias</h3>
          <p className="analysis-muted">{periodLabel(activeMonths)}{comparison ? ` · comparação com ${periodLabel(previousMonths)}` : ""}</p>
        </div>
        <ChoiceButtons label="Movimento" value={filters.movimento} options={MOVEMENT_OPTIONS} onChange={(value) => {
          if (value === filters.movimento) return;
          const next = defaultAnalysisFilters(value);
          if (scope) clearScope(next);
          else setFilters(next);
        }} />
      </div>
      <div className="analysis-toolbar">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Filtros{labels.length ? ` (${labels.length})` : ""}</button>
        <label className="analysis-group-control">
          <span>Agrupar por</span>
          <select value={groupBy} onChange={(event) => setGroupBy(event.target.value)}>
            {GROUP_OPTIONS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        <label className="analysis-compare-control">
          <input type="checkbox" checked={comparison} disabled={!previousMonths.length || Boolean(scope)} onChange={(event) => setCompare(event.target.checked)} />
          <span>Comparar com o período anterior</span>
        </label>
      </div>
      {scope && <div className="analysis-actions"><button type="button" onClick={back}>Voltar às faturas</button><button type="button" onClick={() => clearScope()}>Remover recorte de {scope.mes}</button></div>}
      {!scope && !previousMonths.length && <p className="analysis-muted">Sem intervalo anterior equivalente neste orçamento.</p>}
      {comparison && includesOpenMonth && <p className="analysis-muted">A comparação inclui o mês em andamento. Os valores podem mudar até o fechamento.</p>}
      {labels.length > 0 && (
        <div className="analysis-actions" aria-label="Filtros aplicados">
          {labels.map(({ field, value, label }) => (
            <button type="button" key={JSON.stringify([field, value])} aria-label={`Remover filtro ${label}`} onClick={() => setFilters({
              ...filters,
              [field]: Array.isArray(filters[field]) ? filters[field].filter((item) => item !== value) : ""
            })}>{label} ×</button>
          ))}
          <button type="button" onClick={() => setFilters(defaultAnalysisFilters(filters.movimento))}>Limpar filtros</button>
        </div>
      )}
      {open && <CategoryFilterForm
        key={JSON.stringify(filters)}
        filters={filters}
        setFilters={setFilters}
        close={() => setOpen(false)}
        options={options.map((value) => [value, value])}
        cardOptions={[...cards]}
      />}
      <div className="analysis-totals" role="status">
        <Stats featured items={[
          ["Total do recorte", formatCurrency(amount(current))],
          [expense ? "Pago" : "Recebido", formatCurrency(realized), expense ? "expense" : "income"],
          ["Pendente", formatCurrency(pending), "pending"],
          ...(unknown.length ? [["Sem confirmação", formatCurrency(amount(unknown)), "pending"]] : []),
          ...(comparison ? [["Período anterior", formatCurrency(amount(previous))], ["Variação", signedMoney(amount(current) - amount(previous))]] : [])
        ]} />
        <p className="analysis-muted">{current.length} lançamento(s) no período selecionado.</p>
      </div>
      <ChoiceButtons label="Modo de análise" value={showTransactions ? "items" : "groups"} options={[["groups", "Grupos"], ["items", "Lançamentos"]]} onChange={(value) => setShowTransactions(value === "items")} />
      {showTransactions ? (
        <>
          {comparison && <h4>{periodLabel(activeMonths)}</h4>}
          <EntryList rows={current} />
          {comparison && <Detail title={periodLabel(previousMonths)} value={formatCurrency(amount(previous))}><EntryList rows={previous} /></Detail>}
        </>
      ) : groups.length === 0 ? <p>Nenhum lançamento corresponde aos filtros.</p> : (
        groups.map((group) => {
          const delta = amount(group.current) - amount(group.previous);
          const now = amount(group.current);
          const prior = amount(group.previous);
          const percent = cents(prior) ? delta / Math.abs(prior) : null;
          const summary = comparison ? (
            <span className="analysis-group-values">
              <span>Atual {formatCurrency(now)}</span>
              <span>Anterior {formatCurrency(prior)}</span>
              <span>Δ {signedMoney(delta)}</span>
            </span>
          ) : formatCurrency(now);
          return (
            <Detail key={group.key} title={group.name} value={summary}>
              {largestGroup > 0 && (
                <div className="analysis-bars">
                  <div><span>Atual</span><progress value={Math.abs(now)} max={largestGroup} aria-label={`Magnitude atual de ${group.name}: ${formatCurrency(now)}`} /></div>
                  {comparison && <div><span>Anterior</span><progress value={Math.abs(prior)} max={largestGroup} aria-label={`Magnitude anterior de ${group.name}: ${formatCurrency(prior)}`} /></div>}
                </div>
              )}
              {comparison && <Stats items={[
                ["Atual", formatCurrency(now)], ["Anterior", formatCurrency(prior)],
                ["Diferença", signedMoney(delta)],
                ["Variação", percent === null ? "Sem base" : percent.toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 })]
              ]} />}
              <EntryList rows={group.current} />
              {comparison && <Detail title={group.priorName || periodLabel(previousMonths)} value={formatCurrency(prior)}><EntryList rows={group.previous} /></Detail>}
            </Detail>
          );
        })
      )}
    </section>
  );
}

function billStatus(bill) {
  if (bill.status === "Pago") return "Paga";
  if (!bill.fechada) return "Fatura aberta";
  return bill.status === "Pendente" ? "Fechada a pagar" : "Pagamento sem confirmação";
}

function installmentsByMonth(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.ordinal, row.cardId]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.values()];
}

export function CardAnalysis({ cards, bills, unlinked, installments, months, year, cardId, setCardId, mode, setMode, status, setStatus, closing, setClosing, onCategory }) {
  const current = bills.filter((row) => months.includes(row.mes));
  const cardOptions = new Map([...current, ...installments].map((row) => [row.cardId, row.cartao]));
  for (const card of cards) cardOptions.set(String(card.id), card.nome);
  const rows = current.filter((row) =>
    (!cardId || row.cardId === cardId) &&
    (!status || row.status === status) &&
    (!closing || row.fechada === (closing === "fechada"))
  );
  const future = installments.filter((row) => !cardId || row.cardId === cardId);
  const unmatched = closing ? [] : unlinked.filter((row) => months.includes(row.mes) && (!status || row.status === status));
  const pending = rows.filter((row) => row.status === "Pendente").reduce((value, row) => value + row.valor, 0);
  const paid = rows.filter((row) => row.status === "Pago").reduce((value, row) => value + row.valor, 0);

  return (
    <section className="panel analysis-panel">
      <div className="analysis-heading analysis-heading--with-controls">
        <h3>Cartões</h3>
        <ChoiceButtons label="Visão de cartões" value={mode} options={[["faturas", "Faturas"], ["parcelas", "Parcelas futuras"]]} onChange={setMode} />
      </div>
      <div className="analysis-fields">
        <label>Cartão
          <select value={cardId} onChange={(event) => setCardId(event.target.value)}>
            <option value="">Todos</option>
            {[...cardOptions].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        {mode === "faturas" && (
          <>
            <label>Fechamento
              <select value={closing} onChange={(event) => setClosing(event.target.value)}>
                <option value="">Todos</option><option value="aberta">Aberta</option><option value="fechada">Fechada</option>
              </select>
            </label>
            <label>Pagamento
              <select value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">Todos</option><option value="Pendente">Pendente</option>
                <option value="Pago">Pago</option><option value="Sem confirmação">Sem confirmação</option>
              </select>
            </label>
          </>
        )}
      </div>
      {mode === "parcelas" ? (
        <>
          <p className="analysis-muted">Parcelas já registradas após {monthLabel(months.at(-1) || "o mês selecionado", year)}, inclusive em outros orçamentos.</p>
          <Stats featured items={[["Total comprometido", formatCurrency(amount(future)), "expense"], ["Parcelas registradas", future.length]]} />
          {future.length ? installmentsByMonth(future).map((items) => (
            <Detail key={items[0].id} title={`${items[0].label} · ${items[0].cartao}`} value={formatCurrency(amount(items))}>
              <EntryList rows={items} installments />
            </Detail>
          )) : <p>Nenhuma parcela futura registrada neste recorte.</p>}
        </>
      ) : (
        <>
          <Stats featured items={[
            ["Consumo líquido", formatCurrency(rows.reduce((value, row) => value + row.consumo, 0))],
            ["Valor pendente registrado", formatCurrency(pending), "pending"], ["Valor pago registrado", formatCurrency(paid), "expense"]
          ]} />
          {rows.map((bill) => (
            <Detail key={bill.id} title={<>
              {bill.cartao} · {monthLabel(bill.mes, year)}
              <small className="analysis-status" data-tone={bill.status === "Pago" ? "income" : "pending"}>{billStatus(bill)}</small>
            </>} value={formatCurrency(bill.valor ?? bill.consumo)}>
              <Stats items={[
                ["Consumo líquido", formatCurrency(bill.consumo)], ["Despesa registrada", formatCurrency(bill.valor)],
                ["Limite do mês", bill.limite ? formatCurrency(bill.limite) : "Não informado"],
                ...(bill.diferenca != null ? [["Consumo menos despesa", signedMoney(bill.diferenca)]] : [])
              ]} />
              <p className="analysis-muted">Fechamento {bill.fechada ? "confirmado" : "em aberto"} · Pagamento {bill.status.toLowerCase()}.</p>
              {bill.recorded.length > 1 && <p className="analysis-warning">Há mais de uma despesa associada a esta fatura. Confira os registros abaixo.</p>}
              {!bill.items.length && <p className="analysis-muted">Fatura sem composição de compras e estornos.</p>}
              <EntryList rows={bill.items} />
              {bill.recorded.length > 0 && <Detail title="Registros em Despesas" value={formatCurrency(bill.valor)}><EntryList rows={bill.recorded} /></Detail>}
              {(bill.items.length > 0 || bill.recorded.length > 0) && <button type="button" onClick={() => onCategory(bill)}>Analisar por categoria</button>}
            </Detail>
          ))}
          {!cardId && unmatched.length > 0 && <Detail title="Faturas sem vínculo com um cartão" value={formatCurrency(amount(unmatched))}><EntryList rows={unmatched} /></Detail>}
          {rows.length === 0 && (cardId || !unmatched.length) && <p>Nenhuma fatura neste recorte.</p>}
        </>
      )}
    </section>
  );
}
