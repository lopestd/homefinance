import { useCallback, useMemo, useState } from "react";
import useRelatorios from "../hooks/useRelatorios";
import { formatCurrency, MONTHS_ORDER } from "../utils/appUtils";
import { TabNavigation } from "../components/reports";
import ReportSearch from "../components/reports/ReportSearch";
import { filterGroupedReportRows, normalizeReportSearch, sumReportFields } from "../utils/reportSearch";
import ReportsAnalysis from "../components/reports/ReportsAnalysis";
import Modal from "../components/Modal";

const CREDITO_TAG = "[CREDITO]";

const normalizeText = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();

const MONTH_INDEX_MAP = new Map(
  MONTHS_ORDER.map((mes, index) => [normalizeText(mes), index])
);

const getMonthCalendarIndex = (mes) => {
  const index = MONTH_INDEX_MAP.get(normalizeText(mes));
  return Number.isInteger(index) ? index : Number.MAX_SAFE_INTEGER;
};

const sortLancamentosByMesData = (lancamentos) =>
  [...lancamentos].sort((a, b) => {
    const mesCompare = getMonthCalendarIndex(a?.mes) - getMonthCalendarIndex(b?.mes);
    if (mesCompare !== 0) return mesCompare;
    return String(a?.data || "").localeCompare(String(b?.data || ""));
  });

const stripCreditoTag = (descricao) => {
  const text = String(descricao || "").trim();
  if (text === CREDITO_TAG) return "";
  if (text.startsWith(`${CREDITO_TAG} `)) return text.slice(CREDITO_TAG.length).trim();
  return text;
};

const stripDescricaoParcela = (descricao) =>
  String(descricao || "").replace(/\s*\(\d+\/\d+\)\s*$/, "").trim();

const getDescricaoAgrupada = (descricao, tipoRecorrencia) => {
  const text = String(descricao || "").trim();
  if (!text) return "Sem descricao";
  if (normalizeText(tipoRecorrencia) !== "parcelado") return text;
  const semParcela = stripDescricaoParcela(text);
  return semParcela || "Sem descricao";
};

const isCreditoLancamento = (lancamento) =>
  Number(lancamento?.valor) < 0 || String(lancamento?.descricao || "").startsWith(CREDITO_TAG);

const getSignedLancamentoValor = (lancamento) => {
  const valor = Math.abs(Number(lancamento?.valor) || 0);
  return isCreditoLancamento(lancamento) ? -valor : valor;
};

const roundMoney = (value) => Math.round((Number(value) || 0) * 100) / 100;

const formatDate = (value) => {
  if (!value) return "-";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("pt-BR", { timeZone: "UTC" });
};

const MetricCard = ({ title, value, subtitle, tone = "neutral", onValueClick }) => (
  <div className={`reports-metric-card reports-metric-card--${tone}`}>
    <span className="reports-metric-card__label">{title}</span>
    {onValueClick ? (
      <button type="button" className="reports-metric-card__value reports-metric-card__value--action" onClick={onValueClick} aria-label={`Ver lançamentos: ${title}, ${value}`}>
        {value}
      </button>
    ) : <strong className="reports-metric-card__value">{value}</strong>}
    {subtitle ? <span className="reports-metric-card__subtitle">{subtitle}</span> : null}
  </div>
);

const DataTable = ({ columns, rows, emptyMessage, className = "", onRowClick }) => (
  <div className={`reports-table ${className}`.trim()}>
    <table className="reports-table__table">
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column.key}>{column.label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td colSpan={columns.length} className="reports-table__empty">
              {emptyMessage}
            </td>
          </tr>
        ) : (
          rows.map((row, index) => (
            <tr
              key={row.id || `${row.categoria || row.mes || "row"}-${index}`}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={onRowClick ? "reports-table__row--interactive" : undefined}
            >
              {columns.map((column) => (
                <td key={column.key}>{column.render ? column.render(row) : row[column.key]}</td>
              ))}
            </tr>
          ))
        )}
      </tbody>
    </table>
  </div>
);

const RelatoriosPage = ({
  orcamentos,
  selectedOrcamentoId,
  setSelectedOrcamentoId,
  receitas,
  despesas,
  cartoes,
  lancamentosCartao,
  categorias
}) => {
  const [activeTab, setActiveTab] = useState("visao-geral");
  const [selectedGastoGrupo, setSelectedGastoGrupo] = useState(null);
  const [searchGastos, setSearchGastos] = useState("");
  const [termosGastos, setTermosGastos] = useState([]);
  const adicionarTermoGasto = () => {
    const termo = searchGastos.trim();
    if (!termo) return;
    setTermosGastos((termos) => termos.some((item) => normalizeReportSearch(item) === normalizeReportSearch(termo)) ? termos : [...termos, termo]);
    setSearchGastos("");
  };

  const {
    filters,
    setFilters,
    effectiveOrcamentoId,
    mesesOrcamento,
    mesInicio,
    mesFim,
    mesesSelecionados
  } = useRelatorios(orcamentos, selectedOrcamentoId);

  const currentOrcamento = useMemo(
    () => orcamentos.find((orcamento) => String(orcamento.id) === String(effectiveOrcamentoId)),
    [orcamentos, effectiveOrcamentoId]
  );

  const categoriasMap = useMemo(
    () => new Map((categorias || []).map((categoria) => [categoria.id, categoria.nome])),
    [categorias]
  );

  const mesesSelecionadosSet = useMemo(() => new Set(mesesSelecionados), [mesesSelecionados]);

  const getCategoriaNome = useCallback(
    (item) => item.categoria || categoriasMap.get(item.categoriaId) || "Sem categoria",
    [categoriasMap]
  );

  const getMesesItem = useCallback((item) => {
    if (Array.isArray(item.meses) && item.meses.length > 0) return item.meses;
    if (item.mesReferencia) return [item.mesReferencia];
    if (item.mes) return [item.mes];
    return [];
  }, []);

  const getTipoGasto = useCallback((item) => {
    if (item.tipoRecorrencia === "FIXO") return "Fixo";
    if (item.tipoRecorrencia === "PARCELADO") return "Parcelado";
    return "Eventual";
  }, []);

  const countOcorrencias = useCallback(
    (item, validMonthsSet) => getMesesItem(item).filter((mes) => validMonthsSet.has(mes)).length,
    [getMesesItem]
  );

  const despesasOrcamento = useMemo(
    () => despesas.filter((despesa) => String(despesa.orcamentoId) === String(effectiveOrcamentoId)),
    [despesas, effectiveOrcamentoId]
  );

  const isFaturaTecnica = useCallback((despesa) => {
    const descricao = normalizeText(despesa.descricao);
    return (
      descricao.startsWith("fatura do cartao ") ||
      descricao.startsWith("pagamento da fatura do cartao ") ||
      descricao.startsWith("fatura cartao ")
    );
  }, []);

  const lancamentosPeriodo = useMemo(
    () => lancamentosCartao.filter((lancamento) =>
      String(lancamento.orcamentoId) === String(effectiveOrcamentoId) &&
      countOcorrencias(lancamento, mesesSelecionadosSet) > 0
    ),
    [lancamentosCartao, effectiveOrcamentoId, countOcorrencias, mesesSelecionadosSet]
  );

  const gastosCanonicos = useMemo(() => {
    const rows = [];
    const faturaPrefixes = [
      "fatura do cartao ",
      "pagamento da fatura do cartao ",
      "fatura cartao "
    ];

    const getCartaoDaFatura = (despesa) => {
      const descricaoNormalizada = normalizeText(despesa.descricao);
      const prefix = faturaPrefixes.find((item) => descricaoNormalizada.startsWith(item));
      if (!prefix) return null;
      const nomeCartaoNormalizado = descricaoNormalizada.slice(prefix.length).trim();
      return (cartoes || []).find((cartao) => normalizeText(cartao.nome) === nomeCartaoNormalizado) || null;
    };

    const lancamentosPorCartaoMes = new Map();
    lancamentosPeriodo.forEach((lancamento) => {
      const mesesAtivos = getMesesItem(lancamento).filter((mes) => mesesSelecionadosSet.has(mes));
      mesesAtivos.forEach((mes) => {
        const key = `${String(lancamento.cartaoId)}::${mes}`;
        const current = lancamentosPorCartaoMes.get(key) || [];
        lancamentosPorCartaoMes.set(key, [...current, lancamento]);
      });
    });

    const appendRow = (payload) => {
      const referencia = roundMoney(payload.referencia ?? payload.valor ?? 0);
      const realizado = roundMoney(payload.realizado ?? 0);
      const aberto = roundMoney(referencia - realizado);
      const descricao = String(payload.descricao || "Sem descricao").trim() || "Sem descricao";
      rows.push({
        quantidade: 1,
        valor: referencia,
        referencia,
        realizado,
        aberto,
        conciliacao: payload.conciliacao || "NORMAL",
        ...payload,
        descricao,
        descricaoAgrupada: getDescricaoAgrupada(descricao, payload.tipoRecorrencia)
      });
    };

    despesasOrcamento.forEach((despesa) => {
      const mesesAtivos = getMesesItem(despesa).filter((mes) => mesesSelecionadosSet.has(mes));
      if (mesesAtivos.length === 0) return;

      const origemBase = isFaturaTecnica(despesa) ? "Fatura" : "Despesa";

      mesesAtivos.forEach((mes, index) => {
        const valorOficial = roundMoney(Math.abs(Number(despesa.valor) || 0));
        const realizadoOficial = despesa.status === "Pago" ? valorOficial : 0;
        const cartaoFatura = origemBase === "Fatura" ? getCartaoDaFatura(despesa) : null;
        const lancamentosFatura = cartaoFatura
          ? (lancamentosPorCartaoMes.get(`${String(cartaoFatura.id)}::${mes}`) || [])
          : [];

        if (origemBase === "Fatura" && lancamentosFatura.length > 0) {
          const composicao = lancamentosFatura
            .map((lancamento) => ({
              lancamento,
              valorOriginal: roundMoney(getSignedLancamentoValor(lancamento))
            }))
            .filter((item) => item.valorOriginal !== 0);

          if (composicao.length > 0) {
            composicao.forEach((item, composicaoIndex) => {
              const valorLancamento = item.valorOriginal;
              const realizado = despesa.status === "Pago" ? valorLancamento : 0;
              appendRow({
                id: `fatura-${despesa.id || despesa.descricao || "item"}-${mes}-${item.lancamento.id || composicaoIndex}`,
                categoria: getCategoriaNome(item.lancamento),
                tipoGasto: getTipoGasto(item.lancamento),
                origem: "Cartao",
                descricao: stripCreditoTag(item.lancamento.descricao) || despesa.descricao || "Sem descricao",
                complemento: item.lancamento.complemento || despesa.complemento || "-",
                mes,
                data: item.lancamento.data || despesa.data || "",
                referencia: valorLancamento,
                valorOriginal: valorLancamento,
                realizado,
                status: despesa.status || "-",
                cartao: cartaoFatura?.nome || "-",
                tipoRecorrencia: item.lancamento.tipoRecorrencia || despesa.tipoRecorrencia || "EVENTUAL",
                parcela: item.lancamento.parcela ?? despesa.parcela ?? "-",
                totalParcelas: item.lancamento.totalParcelas ?? item.lancamento.qtdParcelas ?? despesa.totalParcelas ?? despesa.qtdParcelas ?? "-",
                orcamento: currentOrcamento?.label || "-",
                referenciaId: despesa.id || "-",
                referenciaDescricao: despesa.descricao || "-",
                observacao: "Lancamento de cartao vinculado a fatura",
                conciliacao: "CONCILIADA"
              });
            });
            return;
          }
        }

        const categoriaFallback = origemBase === "Fatura" ? "Fatura nao conciliada" : getCategoriaNome(despesa);
        appendRow({
          id: `${origemBase.toLowerCase()}-${despesa.id || despesa.descricao || "item"}-${mes}-${index}`,
          categoria: categoriaFallback,
          tipoGasto: getTipoGasto(despesa),
          origem: origemBase === "Fatura" ? "Fatura" : origemBase,
          descricao: despesa.descricao || "Sem descricao",
          complemento: despesa.complemento || "-",
          mes,
          data: despesa.data || "",
          referencia: valorOficial,
          realizado: realizadoOficial,
          status: despesa.status || "-",
          cartao: cartaoFatura?.nome || "-",
          tipoRecorrencia: despesa.tipoRecorrencia || "EVENTUAL",
          parcela: despesa.parcela ?? "-",
          totalParcelas: despesa.totalParcelas ?? despesa.qtdParcelas ?? "-",
          orcamento: currentOrcamento?.label || "-",
          referenciaId: despesa.id || "-",
          referenciaDescricao: despesa.descricao || "-",
          observacao: origemBase === "Fatura" ? "Fatura sem composicao de cartao para o mes selecionado" : "-",
          conciliacao: origemBase === "Fatura" ? "NAO_CONCILIADA" : "NORMAL"
        });
      });
    });

    return rows.sort((a, b) => Math.abs(b.referencia) - Math.abs(a.referencia));
  }, [
    despesasOrcamento,
    mesesSelecionadosSet,
    cartoes,
    lancamentosPeriodo,
    getMesesItem,
    isFaturaTecnica,
    getCategoriaNome,
    getTipoGasto,
    currentOrcamento
  ]);

  const gastosResumo = useMemo(() => {
    const map = new Map();
    gastosCanonicos.forEach((row) => {
      const descricaoAgrupada = row.descricaoAgrupada || row.descricao || "Sem descricao";
      const key = `${row.categoria}::${descricaoAgrupada}`;
      const current = map.get(key) || {
        id: key,
        categoria: row.categoria,
        descricao: descricaoAgrupada,
        origem: row.origem,
        tipoGasto: row.tipoGasto,
        quantidade: 0,
        referencia: 0,
        realizado: 0,
        aberto: 0,
        naoConciliadas: 0,
        tiposGasto: new Set(),
        origens: new Set(),
        lancamentos: []
      };

      const tiposGasto = new Set(current.tiposGasto);
      tiposGasto.add(row.tipoGasto);
      const origens = new Set(current.origens);
      origens.add(row.origem);

      map.set(key, {
        ...current,
        origem: Array.from(origens).sort().join(" / "),
        tipoGasto: Array.from(tiposGasto).sort().join(" / "),
        quantidade: current.quantidade + (row.quantidade || 1),
        referencia: roundMoney(current.referencia + row.referencia),
        realizado: roundMoney(current.realizado + row.realizado),
        aberto: roundMoney(current.aberto + row.aberto),
        naoConciliadas: current.naoConciliadas + (row.conciliacao === "NAO_CONCILIADA" ? 1 : 0),
        tiposGasto,
        origens,
        lancamentos: [...current.lancamentos, row]
      });
    });

    return Array.from(map.values())
      .map((row) => ({
        ...row,
        lancamentos: sortLancamentosByMesData(row.lancamentos)
      }))
      .sort((a, b) => Math.abs(b.referencia) - Math.abs(a.referencia));
  }, [gastosCanonicos]);

  const categoriasResumo = useMemo(() => {
    const map = new Map();
    gastosCanonicos.forEach((row) => {
      const key = row.categoria || "Sem categoria";
      const current = map.get(key) || {
        id: key,
        categoria: key,
        descricao: "Consolidado por categoria",
        origem: row.origem,
        tipoGasto: row.tipoGasto,
        quantidade: 0,
        descricoes: 0,
        referencia: 0,
        realizado: 0,
        aberto: 0,
        naoConciliadas: 0,
        origens: new Set(),
        tiposGasto: new Set(),
        descricoesSet: new Set(),
        lancamentos: []
      };

      const origens = new Set(current.origens);
      origens.add(row.origem);
      const tiposGasto = new Set(current.tiposGasto);
      tiposGasto.add(row.tipoGasto);
      const descricoesSet = new Set(current.descricoesSet);
      descricoesSet.add(row.descricao);

      map.set(key, {
        ...current,
        origem: Array.from(origens).sort().join(" / "),
        tipoGasto: Array.from(tiposGasto).sort().join(" / "),
        quantidade: current.quantidade + (row.quantidade || 1),
        descricoes: descricoesSet.size,
        referencia: roundMoney(current.referencia + row.referencia),
        realizado: roundMoney(current.realizado + row.realizado),
        aberto: roundMoney(current.aberto + row.aberto),
        naoConciliadas: current.naoConciliadas + (row.conciliacao === "NAO_CONCILIADA" ? 1 : 0),
        origens,
        tiposGasto,
        descricoesSet,
        lancamentos: [...current.lancamentos, row]
      });
    });

    const totalReferencia = Array.from(map.values()).reduce((acc, row) => acc + row.referencia, 0);
    return Array.from(map.values())
      .map((row) => ({
        ...row,
        lancamentos: sortLancamentosByMesData(row.lancamentos),
        participacao: totalReferencia > 0 ? (row.referencia / totalReferencia) * 100 : 0
      }))
      .sort((a, b) => Math.abs(b.referencia) - Math.abs(a.referencia));
  }, [gastosCanonicos]);

  const gastosTotais = useMemo(
    () => gastosResumo.reduce(
      (acc, row) => ({
        referencia: roundMoney(acc.referencia + row.referencia),
        realizado: roundMoney(acc.realizado + row.realizado),
        aberto: roundMoney(acc.aberto + row.aberto),
        quantidade: acc.quantidade + row.quantidade
      }),
      { referencia: 0, realizado: 0, aberto: 0, quantidade: 0 }
    ),
    [gastosResumo]
  );

  const categoriasTotais = useMemo(
    () => categoriasResumo.reduce(
      (acc, row) => ({
        referencia: roundMoney(acc.referencia + row.referencia),
        realizado: roundMoney(acc.realizado + row.realizado),
        aberto: roundMoney(acc.aberto + row.aberto),
        quantidade: acc.quantidade + row.quantidade
      }),
      { referencia: 0, realizado: 0, aberto: 0, quantidade: 0 }
    ),
    [categoriasResumo]
  );

  const consistenciaCategoriasGastos = useMemo(() => {
    const diffReferencia = roundMoney(categoriasTotais.referencia - gastosTotais.referencia);
    const diffRealizado = roundMoney(categoriasTotais.realizado - gastosTotais.realizado);
    const diffAberto = roundMoney(categoriasTotais.aberto - gastosTotais.aberto);
    const ok = Math.abs(diffReferencia) <= 0.01 && Math.abs(diffRealizado) <= 0.01 && Math.abs(diffAberto) <= 0.01;
    return {
      ok,
      diffReferencia,
      diffRealizado,
      diffAberto
    };
  }, [categoriasTotais, gastosTotais]);

  const totalFaturasNaoConciliadas = useMemo(
    () => gastosCanonicos.filter((row) => row.conciliacao === "NAO_CONCILIADA").length,
    [gastosCanonicos]
  );

  const totalInconsistencias = useMemo(
    () => gastosCanonicos.filter((row) => roundMoney(row.referencia - (row.realizado + row.aberto)) !== 0).length,
    [gastosCanonicos]
  );

  const tabs = useMemo(
    () => [
      { id: "visao-geral", label: "Visão Geral", icon: "\uD83D\uDCCA" },
      { id: "fluxo", label: "Fluxo", icon: "\uD83D\uDCC8" },
      { id: "categorias", label: "Categorias", icon: "\uD83C\uDFF7\uFE0F" },
      { id: "gastos", label: "Gastos", icon: "\uD83D\uDCCB" },
      { id: "cartoes", label: "Cartões", icon: "\uD83D\uDCB3" }
    ],
    []
  );

  const columnsGastosResumo = useMemo(
    () => [
      { key: "categoria", label: "Categoria" },
      { key: "descricao", label: "Descricao" },
      { key: "origem", label: "Origem" },
      { key: "tipoGasto", label: "Tipo de Gasto" },
      { key: "quantidade", label: "Qtd. Lancamentos" },
      { key: "referencia", label: "Total", render: (row) => formatCurrency(row.referencia) },
      { key: "realizado", label: "Realizado", render: (row) => formatCurrency(row.realizado) },
      {
        key: "aberto",
        label: "Em aberto",
        render: (row) => <span className={row.aberto > 0 ? "reports-value-warning" : "reports-value-positive"}>{formatCurrency(row.aberto)}</span>
      },
      { key: "naoConciliadas", label: "Nao conciliadas" }
    ],
    []
  );

  const columnsGastosDetalhados = useMemo(
    () => [
      { key: "mes", label: "Mes" },
      { key: "data", label: "Data", render: (row) => formatDate(row.data) },
      { key: "origem", label: "Origem" },
      { key: "tipoGasto", label: "Tipo" },
      { key: "descricao", label: "Descricao" },
      { key: "complemento", label: "Complemento" },
      { key: "cartao", label: "Cartao" },
      { key: "valor", label: "Valor do item", render: (row) => formatCurrency(row.valor) },
      { key: "realizado", label: "Realizado", render: (row) => formatCurrency(row.realizado) },
      { key: "aberto", label: "Em aberto", render: (row) => formatCurrency(row.aberto) },
      {
        key: "conciliacao",
        label: "Conciliacao",
        render: (row) => row.conciliacao === "NAO_CONCILIADA" ? "Nao conciliada" : row.conciliacao === "CONCILIADA" ? "Conciliada" : "Normal"
      },
      { key: "status", label: "Status" }
    ],
    []
  );

  const gastosFiltrados = useMemo(() => filterGroupedReportRows(gastosResumo, columnsGastosResumo, [...termosGastos, searchGastos]), [gastosResumo, columnsGastosResumo, termosGastos, searchGastos]);
  const totaisGastosFiltrados = sumReportFields(gastosFiltrados, ["referencia", "realizado", "aberto"]);
  const abrirGastosFiltrados = () => {
    const lancamentos = sortLancamentosByMesData(gastosFiltrados.flatMap((grupo) => grupo.lancamentos));
    setSelectedGastoGrupo({
      modalScope: "filtro",
      categoria: "Todas as categorias",
      descricao: "Todos os grupos encontrados",
      ...totaisGastosFiltrados,
      quantidade: lancamentos.length,
      lancamentos
    });
  };
  return (
    <div className="page-grid reports-page">
      <div className="hf-card reports-controls">
        <section className="reports-header" aria-label="Período dos relatórios">
          <form className="reports-filters" onSubmit={(event) => event.preventDefault()}>
            <label className="field reports-filters__field reports-filters__field--orcamento">
              Orçamento
              <select
                value={effectiveOrcamentoId}
                onChange={(event) => {
                  const nextId = orcamentos.find((orcamento) => String(orcamento.id) === event.target.value)?.id ?? "";
                  setSelectedOrcamentoId(nextId);
                }}
              >
                {orcamentos.length === 0 ? <option value="">Sem orçamentos</option> : orcamentos.map((orcamento) => (
                  <option key={orcamento.id} value={orcamento.id}>{orcamento.label}</option>
                ))}
              </select>
            </label>
            <label className="field reports-filters__field reports-filters__field--inicio">
              Início
              <select value={mesInicio || ""} onChange={(event) => setFilters((prev) => ({ ...prev, mesInicio: event.target.value }))}>
                {mesesOrcamento.map((mes) => <option key={mes} value={mes}>{mes}</option>)}
              </select>
            </label>
            <label className="field reports-filters__field reports-filters__field--fim">
              Fim
              <select value={mesFim || ""} onChange={(event) => setFilters((prev) => ({ ...prev, mesFim: event.target.value }))}>
                {mesesOrcamento.map((mes) => <option key={mes} value={mes}>{mes}</option>)}
              </select>
            </label>
            <label className="field reports-filters__field reports-filters__field--visao">
              Visão
              <select value={filters.visao} onChange={(event) => setFilters((prev) => ({ ...prev, visao: event.target.value }))}>
                <option value="Mensal">Mensal</option>
                <option value="Acumulada">Acumulada</option>
              </select>
            </label>
          </form>
        </section>
        <nav className="reports-navigation" aria-label="Relatórios">
          <TabNavigation tabs={tabs} activeTab={activeTab} onTabChange={setActiveTab} />
        </nav>
      </div>

      <div className="tab-content">
        <ReportsAnalysis
          key={effectiveOrcamentoId}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          budget={currentOrcamento}
          budgets={orcamentos}
          months={mesesSelecionados}
          available={mesesOrcamento}
          data={{ receitas, despesas, cartoes, lancamentosCartao, categorias }}
        />

        {activeTab === "gastos" && (
          <>
            <section className="panel">
              <ReportSearch label="Pesquisar gastos" value={searchGastos} onChange={setSearchGastos} terms={termosGastos} onAdd={adicionarTermoGasto} onRemove={(index) => setTermosGastos((terms) => terms.filter((_, i) => i !== index))} onClear={() => { setTermosGastos([]); setSearchGastos(""); }} count={gastosFiltrados.length} total={gastosResumo.length} />
            </section>
            <section className="reports-metrics-grid">
              <MetricCard title="Grupos de gastos" value={String(gastosFiltrados.length)} subtitle="Clique no número para ver os lançamentos" tone="neutral" onValueClick={abrirGastosFiltrados} />
              <MetricCard title="Despesa total" value={formatCurrency(totaisGastosFiltrados.referencia)} subtitle="Clique no valor para ver os lançamentos" tone="negative" onValueClick={abrirGastosFiltrados} />
              <MetricCard title="Despesa paga" value={formatCurrency(totaisGastosFiltrados.realizado)} subtitle={`Em aberto ${formatCurrency(totaisGastosFiltrados.aberto)}`} tone="negative" />
            </section>

            {!consistenciaCategoriasGastos.ok && (
              <section className="panel">
                <div className="reports-section-head">
                  <div>
                    <h3 className="panel-title">Inconsistencia detectada</h3>
                    <p className="reports-section-head__subtitle">
                      Diferencas entre abas. Referencia {formatCurrency(consistenciaCategoriasGastos.diffReferencia)},
                      Realizado {formatCurrency(consistenciaCategoriasGastos.diffRealizado)},
                      Aberto {formatCurrency(consistenciaCategoriasGastos.diffAberto)}.
                    </p>
                  </div>
                </div>
              </section>
            )}

            {(totalFaturasNaoConciliadas > 0 || totalInconsistencias > 0) && (
              <section className="panel">
                <div className="reports-section-head">
                  <div>
                    <h3 className="panel-title">Alertas de conciliacao</h3>
                    <p className="reports-section-head__subtitle">
                      {`${totalFaturasNaoConciliadas} fatura(s) sem composicao no cartao e ${totalInconsistencias} linha(s) fora da igualdade referencia = realizado + aberto.`}
                    </p>
                  </div>
                </div>
              </section>
            )}

            <section className="panel">
              <div className="reports-section-head">
                <div>
                  <h3 className="panel-title">Gastos agrupados</h3>
                  <p className="reports-section-head__subtitle">Cada linha totaliza eventos canônicos por categoria e descricao, com origem e status de conciliacao visiveis.</p>
                </div>
              </div>
              <DataTable
                columns={columnsGastosResumo}
                rows={gastosFiltrados}
                emptyMessage={searchGastos.trim() || termosGastos.length ? "Nenhum resultado para a pesquisa." : "Sem gastos no periodo."}
                onRowClick={(row) => setSelectedGastoGrupo({ ...row, modalScope: "gastos" })}
              />
            </section>
          </>
        )}

      </div>

      <Modal
        open={Boolean(selectedGastoGrupo)}
        title={
          selectedGastoGrupo
            ? selectedGastoGrupo.modalScope === "filtro"
              ? "Lançamentos encontrados"
              : selectedGastoGrupo.modalScope === "categorias"
                ? `Detalhamento da categoria - ${selectedGastoGrupo.categoria}`
                : `Detalhamento de gastos - ${selectedGastoGrupo.categoria} / ${selectedGastoGrupo.descricao}`
            : "Detalhamento de gastos"
        }
        onClose={() => setSelectedGastoGrupo(null)}
        headerActions={(
          <button type="button" className="reports-gastos-modal__close-btn" onClick={() => setSelectedGastoGrupo(null)}>
            Fechar
          </button>
        )}
        footer={(
          <button type="button" className="reports-gastos-modal__close-btn" onClick={() => setSelectedGastoGrupo(null)}>
            Fechar
          </button>
        )}
        footerClassName="reports-gastos-modal__footer"
        className="reports-gastos-modal"
      >
        <div className="reports-gastos-modal__content">
          <div className="reports-gastos-modal__summary">
            <div className="reports-gastos-modal__stat">
              <span className="reports-gastos-modal__stat-label">Categoria</span>
              <strong className="reports-gastos-modal__stat-value">{selectedGastoGrupo?.categoria || "-"}</strong>
            </div>
            <div className="reports-gastos-modal__stat">
              <span className="reports-gastos-modal__stat-label">{selectedGastoGrupo?.modalScope === "categorias" ? "Escopo" : "Descricao"}</span>
              <strong className="reports-gastos-modal__stat-value">{selectedGastoGrupo?.descricao || "-"}</strong>
            </div>
            <div className="reports-gastos-modal__stat">
              <span className="reports-gastos-modal__stat-label">Total</span>
              <strong className="reports-gastos-modal__stat-value">{formatCurrency(selectedGastoGrupo?.referencia || 0)}</strong>
            </div>
            <div className="reports-gastos-modal__stat">
              <span className="reports-gastos-modal__stat-label">Realizado / Em aberto</span>
              <strong className="reports-gastos-modal__stat-value">
                {`${formatCurrency(selectedGastoGrupo?.realizado || 0)} / ${formatCurrency(selectedGastoGrupo?.aberto || 0)}`}
              </strong>
            </div>
          </div>

          <div className="reports-section-head reports-gastos-modal__head">
            <div>
              <h4 className="report-card__title">{selectedGastoGrupo?.modalScope === "filtro" ? "Lançamentos do filtro" : "Lancamentos do grupo"}</h4>
              <p className="reports-section-head__subtitle">
                {selectedGastoGrupo?.modalScope === "filtro"
                  ? `${selectedGastoGrupo.quantidade} lançamento(s) nos grupos encontrados`
                  : selectedGastoGrupo
                  ? `Origem ${selectedGastoGrupo.origem || "-"} | Tipo ${selectedGastoGrupo.tipoGasto || "-"} | ${selectedGastoGrupo.quantidade} lancamento(s) no agrupamento`
                  : "Detalhamento dos lancamentos que compoem a linha selecionada."}
              </p>
            </div>
          </div>
          <DataTable
            columns={selectedGastoGrupo?.modalScope === "filtro" ? [{ key: "categoria", label: "Categoria" }, ...columnsGastosDetalhados] : columnsGastosDetalhados}
            rows={selectedGastoGrupo?.lancamentos || []}
            emptyMessage={selectedGastoGrupo?.modalScope === "filtro" ? "Nenhum lançamento encontrado." : "Sem lancamentos para este grupo."}
            className="reports-table--compact reports-gastos-modal__table"
          />
        </div>
      </Modal>
    </div>
  );
};

export { RelatoriosPage };
