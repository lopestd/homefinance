import { useEffect, useState } from "react";
import { AreaChart } from "../charts";
import { formatCurrency } from "../../utils/appUtils";
import { getSaldoAcumulado } from "../../services/saldoApi";
import { amount, budgetYear, cents, monthLabel, periodLabel, projectBalances } from "../../utils/reportAnalysis";
import "./reportAnalysis.css";

export function ChoiceButtons({ label, value, options, onChange }) {
  return (
    <div className="analysis-choices" role="group" aria-label={label}>
      {options.map(([option, name]) => (
        <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>{name}</button>
      ))}
    </div>
  );
}

export function Stats({ items, featured = false }) {
  return (
    <dl className={featured ? "analysis-stats analysis-stats--featured" : "analysis-stats"}>
      {items.map(([label, value, tone]) => (
        <div key={label} data-tone={tone}><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}

export function Detail({ title, value, tone, children }) {
  return (
    <details className="analysis-detail" data-tone={tone}>
      <summary>
        <span className="analysis-detail__label">{title}</span>
        {value != null && <strong>{value}</strong>}
      </summary>
      <div className="analysis-detail__body">{children}</div>
    </details>
  );
}

export function EntryList({ rows, installments = false }) {
  if (!rows.length) return <p className="analysis-muted">Nenhum lançamento neste recorte.</p>;
  return (
    <ul className="analysis-entries">
      {rows.map((row) => (
        <li key={row.id}>
          <div className="analysis-entry__description">
            <strong>{row.descricao}</strong>{row.complemento && <span> · {row.complemento}</span>}
            <small>
              {[row.label || row.mes, row.categoria, row.cartao || row.origem,
                row.tipo, installments
                  ? [row.parcela > 0 && `Parcela ${row.parcela}/${row.totalParcelas}`, row.termino && `Última prevista em ${row.termino}`].filter(Boolean).join(" · ")
                  : row.status, row.simulado && "Adiado na simulação"].filter(Boolean).join(" · ")}
            </small>
          </div>
          <strong className="analysis-entry__amount">{formatCurrency(row.valor)}</strong>
        </li>
      ))}
    </ul>
  );
}

export function Overview({ cash, months, onFlow, onBills, year }) {
  const current = cash.filter((row) => months.includes(row.mes));
  const byMovement = (rows, movement) => rows.filter((row) => row.movimento === movement);
  const done = current.filter((row) => row.realizado);
  const received = amount(byMovement(done, "receitas"));
  const paid = amount(byMovement(done, "despesas"));
  const result = received - paid;
  const pending = current.filter((row) => row.pendente);
  const expenses = byMovement(pending, "despesas");
  const incomes = byMovement(pending, "receitas");
  const pendingBills = expenses.filter((row) => row.origem === "Fatura");

  return (
    <section className="panel analysis-panel">
      <div className="analysis-heading analysis-heading--with-controls">
        <div>
          <h3>Revisão do período</h3>
          <p className="analysis-muted">{periodLabel(months)} {year ? `· ${year}` : ""}</p>
        </div>
        <div className="analysis-actions">
          <button type="button" onClick={onFlow}>Simular no Fluxo</button>
          {pendingBills.length > 0 && <button type="button" onClick={onBills}>Ver faturas pendentes</button>}
        </div>
      </div>
      <Stats featured items={[
        ["Recebido", formatCurrency(received), "income"], ["Pago", formatCurrency(paid), "expense"],
        ["Resultado do período", formatCurrency(result), cents(result) < 0 ? "deficit" : "balance"]
      ]} />
      <section className="analysis-pending">
        <h4>Pendências para conferir</h4>
        <div className="analysis-pending__columns">
          <Detail title="A receber" value={formatCurrency(amount(incomes))} tone="pending"><EntryList rows={incomes} /></Detail>
          <Detail title="A pagar" value={formatCurrency(amount(expenses))} tone="pending"><EntryList rows={expenses} /></Detail>
        </div>
      </section>
    </section>
  );
}

function useOfficialBalances(budgetId, year) {
  const [attempt, setAttempt] = useState(0);
  const key = budgetId && year ? JSON.stringify([budgetId, year, attempt]) : "";
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    getSaldoAcumulado(budgetId, year).then((response) => {
      if (alive) setResult({ key, rows: response?.saldos ?? [] });
    }).catch(() => {
      if (alive) setResult({ key, error: true, rows: [] });
    });
    return () => { alive = false; };
  }, [key, budgetId, year]);
  const current = key && result?.key === key ? result : null;
  return {
    rows: current?.rows ?? [],
    loading: Boolean(key && !current),
    error: Boolean(current?.error),
    retry: () => setAttempt((value) => value + 1)
  };
}

const HISTORY_SERIES = [{ dataKey: "saldo", name: "Saldo final oficial", color: "#2f6fdf" }];
const PROJECTION_SERIES = [{ dataKey: "saldo", name: "Saldo projetado", color: "#2f6fdf" }];
const SIMULATION_SERIES = [...PROJECTION_SERIES, { dataKey: "simulado", name: "Com adiamento", color: "#b45309" }];

export function Flow({ budget, months, available, cash, mode, setMode, simulation, setSimulation }) {
  const year = budgetYear(budget);
  const official = useOfficialBalances(budget?.id, year);
  const map = new Map(official.rows.map((row) => [row.mesNome, row]));
  const first = months[0];
  const horizon = first ? available.slice(available.indexOf(first)) : [];
  const candidates = cash.filter((row) => row.pendente && horizon.includes(row.mes) && row.mes !== horizon.at(-1));
  const selected = candidates.find((row) => row.id === simulation.id);
  const destinations = selected ? horizon.slice(horizon.indexOf(selected.mes) + 1) : [];
  const scenario = destinations.includes(simulation.mes) ? simulation : null;
  const initial = map.get(first)?.saldoInicial;
  const baseline = projectBalances(horizon, initial, cash);
  const projected = scenario ? projectBalances(horizon, initial, cash, scenario) : baseline;
  const firstNegative = projected.find((row) => cents(row.final) < 0);
  const chart = mode === "historico"
    ? months.map((month) => ({ name: month.slice(0, 3), saldo: map.get(month)?.saldoFinal ?? null }))
    : projected.map((row, index) => ({ name: row.mes.slice(0, 3), saldo: baseline[index].final, simulado: row.final }));

  return (
    <section className="panel analysis-panel">
      <div className="analysis-heading analysis-heading--with-controls">
        <h3>Fluxo de caixa</h3>
        <ChoiceButtons label="Modo de fluxo" value={mode} options={[["historico", "Histórico"], ["projecao", "Projeção"]]} onChange={setMode} />
      </div>
      {official.loading && <p role="status">Carregando o saldo oficial…</p>}
      {official.error && (
        <div className="analysis-actions" role="alert"><p>Saldo oficial indisponível.</p><button type="button" onClick={official.retry}>Tentar novamente</button></div>
      )}
      {mode === "historico" ? (
        <>
          {chart.some((row) => row.saldo != null) && <AreaChart data={chart} height={220} series={HISTORY_SERIES} />}
          {!months.length && <p className="analysis-muted">Selecione um orçamento com meses habilitados.</p>}
          {months.map((month) => {
            const row = map.get(month);
            const entries = cash.filter((item) => item.mes === month && item.realizado);
            return (
              <Detail key={month} title={monthLabel(month, year)} value={row ? formatCurrency(row.saldoFinal) : "Saldo indisponível"}>
                <Stats items={[
                  ["Saldo inicial", formatCurrency(row?.saldoInicial)],
                  ["Recebido", formatCurrency(row?.receitasRecebidas), "income"],
                  ["Pago", formatCurrency(row?.despesasPagas), "expense"],
                  ["Resultado", formatCurrency(row ? row.receitasRecebidas - row.despesasPagas : null)]
                ]} />
                <EntryList rows={entries} />
              </Detail>
            );
          })}
        </>
      ) : (
        <>
          <p className="analysis-muted">Usa o saldo inicial oficial e os lançamentos registrados de {periodLabel(horizon).toLowerCase()}. A simulação vale apenas nesta tela.</p>
          <div className="analysis-fields">
            <label>Lançamento para adiar
              <select value={selected?.id ?? ""} onChange={(event) => setSimulation({ id: event.target.value, mes: "" })}>
                <option value="">Sem adiamento</option>
                {candidates.map((row) => <option key={row.id} value={row.id}>{row.mes} · {row.origem} · {row.descricao}{row.complemento ? ` · ${row.complemento}` : ""} · {formatCurrency(row.valor)}</option>)}
              </select>
            </label>
            <label>Novo mês
              <select value={scenario?.mes ?? ""} disabled={!destinations.length} onChange={(event) => setSimulation({ ...simulation, mes: event.target.value })}>
                <option value="">Selecione</option>
                {destinations.map((month) => <option key={month}>{month}</option>)}
              </select>
            </label>
          </div>
          {!projected.length && !official.loading && <p>Projeção indisponível sem o saldo inicial oficial do período.</p>}
          {projected.length > 0 && (
            <>
              <p role="status" className={firstNegative ? "analysis-warning" : ""}>
                {firstNegative
                  ? `Primeiro saldo negativo em ${monthLabel(firstNegative.mes, year)} · ${formatCurrency(firstNegative.final)}`
                  : "Saldo projetado não fica negativo no horizonte exibido."}
              </p>
              <AreaChart data={chart} height={220} series={scenario ? SIMULATION_SERIES : PROJECTION_SERIES} />
              {projected.map((row, index) => (
                <Detail key={row.mes} title={monthLabel(row.mes, year)} value={formatCurrency(row.final)}>
                  <Stats items={[
                    ["Saldo inicial", formatCurrency(row.inicial)], ["Entradas", formatCurrency(row.entradas), "income"],
                    ["Saídas", formatCurrency(row.saidas), "expense"], ...(scenario ? [["Sem adiamento", formatCurrency(baseline[index].final)]] : [])
                  ]} />
                  <EntryList rows={row.rows} />
                </Detail>
              ))}
            </>
          )}
        </>
      )}
    </section>
  );
}
