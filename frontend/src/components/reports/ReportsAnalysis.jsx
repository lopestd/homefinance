import { useMemo, useState } from "react";
import { buildAnalysis, buildFutureInstallments, budgetYear, priorMonths, defaultAnalysisFilters } from "../../utils/reportAnalysis";
import { getCurrentMonthName } from "../../utils/appUtils";
import { Flow, Overview } from "./ReportAnalysisViews";
import { CardAnalysis, CategoryAnalysis } from "./ReportBreakdowns";

export default function ReportsAnalysis({ activeTab, setActiveTab, budget, budgets, months, available, data }) {
  const [filters, setFilters] = useState(defaultAnalysisFilters);
  const [groupBy, setGroupBy] = useState("categoria");
  const [compare, setCompare] = useState(false);
  const [scope, setScope] = useState(null);
  const [flowMode, setFlowMode] = useState("historico");
  const [simulation, setSimulation] = useState({ id: "", mes: "" });
  const [cardMode, setCardMode] = useState("faturas");
  const [cardStatus, setCardStatus] = useState("");
  const [cardClosing, setCardClosing] = useState("");
  const [cardId, setCardId] = useState("");
  const { receitas, despesas, cartoes, lancamentosCartao, categorias } = data;
  const year = budgetYear(budget);
  const previousMonths = priorMonths(months, available);
  const analysis = useMemo(() => buildAnalysis({
    budget, receitas, despesas, cartoes, lancamentosCartao, categorias
  }), [budget, receitas, despesas, cartoes, lancamentosCartao, categorias]);
  const lastMonth = months.at(-1);
  const installments = useMemo(() => buildFutureInstallments(
    budgets, budget, lastMonth, lancamentosCartao, cartoes, categorias
  ), [budgets, budget, lastMonth, lancamentosCartao, cartoes, categorias]);
  const currentScope = scope && months.includes(scope.mes) ? scope : null;

  if (activeTab === "visao-geral") {
    return <Overview cash={analysis.cash} months={months} year={year}
      onFlow={() => { setFlowMode("projecao"); setActiveTab("fluxo"); }}
      onBills={() => { setCardStatus("Pendente"); setCardClosing(""); setCardId(""); setCardMode("faturas"); setActiveTab("cartoes"); }} />;
  }
  if (activeTab === "fluxo") {
    return <Flow budget={budget} months={months} available={available} cash={analysis.cash}
      mode={flowMode} setMode={setFlowMode} simulation={simulation} setSimulation={setSimulation} />;
  }
  if (activeTab === "categorias") {
    return <CategoryAnalysis rows={analysis.spending} months={months} previousMonths={previousMonths}
      filters={currentScope?.filters ?? filters}
      setFilters={(next) => currentScope ? setScope({ ...currentScope, filters: next }) : setFilters(next)}
      groupBy={groupBy} setGroupBy={setGroupBy} compare={compare} setCompare={setCompare} scope={currentScope}
      includesOpenMonth={year === new Date().getFullYear() && months.includes(getCurrentMonthName())}
      clearScope={(nextFilters) => { if (nextFilters) setFilters(nextFilters); setScope(null); }}
      back={() => { setScope(null); setActiveTab("cartoes"); }} />;
  }
  if (activeTab === "cartoes") {
    return <CardAnalysis cards={cartoes} bills={analysis.bills} unlinked={analysis.unlinked} installments={installments}
      months={months} year={year} cardId={cardId} setCardId={setCardId} mode={cardMode} setMode={setCardMode}
      status={cardStatus} setStatus={setCardStatus} closing={cardClosing} setClosing={setCardClosing}
      onCategory={(bill) => {
        setScope({ mes: bill.mes, filters: { ...defaultAnalysisFilters(), cartoes: [bill.cardId] } });
        setActiveTab("categorias");
      }} />;
  }
  return null;
}
