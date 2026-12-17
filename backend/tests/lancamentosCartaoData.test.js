const assert = require("node:assert/strict");
const { test } = require("node:test");

// Keep service tests independent of database credentials and connections.
const dbPath = require.resolve("../src/storage/db");
const pool = {};
require.cache[dbPath] = { exports: { pool } };
const repository = require("../src/repositories/configRepository");
const controller = require("../src/controllers/lancamentosCartaoController");

const userId = 1;
const orcamento2026 = 26;
const orcamento2027 = 27;
const compra = {
  orcamentoId: orcamento2027,
  cartaoId: 2,
  categoriaId: 3,
  descricao: "Compra de dezembro",
  valor: 119,
  data: "2026-12-17",
  mesReferencia: "Janeiro",
  tipoRecorrencia: "EVENTUAL"
};

const result = (rows = []) => ({ rows, rowCount: rows.length });

const setup = (t) => {
  const orcamentos = [
    { id: orcamento2026, ano: 2026, usuario: userId, meses: [1, 11, 12] },
    { id: orcamento2027, ano: 2027, usuario: userId, meses: [1, 2] },
    { id: 28, ano: 2028, usuario: userId, meses: [1] },
    { id: 37, ano: 2027, usuario: 10, meses: [1] }
  ];
  const faturasFechadas = new Set([`${userId}:2:${orcamento2026}:12`]);
  const historico = [
    { id: "41", id_usuario: userId, cartao_id: "2", orcamento_id: "26", mes_referencia: 12, tipo_recorrencia: "EVENTUAL", data: "2026-12-10", valor: 80 },
    { id: "42", id_usuario: userId, cartao_id: "2", orcamento_id: "27", mes_referencia: 1, tipo_recorrencia: "EVENTUAL", data: "2027-01-05", valor: 110 },
    { id: "43", id_usuario: userId, cartao_id: "2", orcamento_id: "27", mes_referencia: 1, tipo_recorrencia: "FIXO", data: "2027-01-06", valor: 25 },
    { id: "44", id_usuario: userId, cartao_id: "2", orcamento_id: "27", mes_referencia: 1, tipo_recorrencia: "PARCELADO", data: "2027-01-07", valor: 50, parcela_atual: 1, total_parcelas: 2 }
  ];
  const gravacoes = [];
  const despesasCriadas = [];
  const client = {
    async query(sql, params) {
      if (sql.includes("JOIN admhomefinance.orcamento_meses")) {
        const [usuario, id, anos, mes] = params;
        const anosAceitos = Array.isArray(anos) ? anos : [anos];
        return result(orcamentos.filter((orcamento) => orcamento.usuario === usuario &&
          orcamento.id === id && anosAceitos.includes(orcamento.ano) && orcamento.meses.includes(mes)));
      }
      if (sql.includes("ANY($2::int[])")) {
        const [usuario, ids] = params;
        const idsDisponiveis = sql.includes(".orcamentos")
          ? orcamentos.filter((orcamento) => orcamento.usuario === usuario).map(({ id }) => id)
          : sql.includes(".cartoes") ? [2, 4] : [3];
        return result(ids.filter((id) => idsDisponiveis.includes(id)).map((id) => ({ id })));
      }
      if (sql.includes("FROM admhomefinance.cartao_faturas_fechadas")) {
        return result(faturasFechadas.has(params.join(":")) ? [{}] : []);
      }
      if (sql.includes("SELECT id, ano FROM admhomefinance.orcamentos")) {
        return result(orcamentos.filter((orcamento) => orcamento.usuario === params[0]));
      }
      if (sql.includes("SELECT orcamento_id, mes FROM admhomefinance.orcamento_meses")) {
        return result(orcamentos.filter((orcamento) => orcamento.usuario === params[0])
          .flatMap(({ id, meses }) => meses.map((mes) => ({ orcamento_id: id, mes }))));
      }
      if (sql.includes("FROM admhomefinance.categorias")) {
        return result([{ id: 3, nome: "Bancos/Cartões" }]);
      }
      if (sql.includes("SELECT id, nome FROM admhomefinance.cartoes")) {
        return result([{ id: 2, nome: "Cartão de teste" }]);
      }
      if (sql.includes("SUM(")) {
        const [, , orcamentoId, mesReferencia] = params;
        const total = gravacoes.filter((lancamento) => lancamento.orcamentoId === orcamentoId && lancamento.mesReferencia === mesReferencia)
          .reduce((soma, lancamento) => soma + lancamento.valor, 0);
        return result([{ total }]);
      }
      if (sql.includes("SELECT limite") || sql.includes("FROM admhomefinance.despesas")) {
        return result();
      }
      if (sql.startsWith("SELECT tipo_recorrencia") && sql.includes("FROM admhomefinance.lancamentos_cartao")) {
        const [id, usuario] = params;
        return result(historico.filter((registro) => registro.id === String(id) && registro.id_usuario === usuario));
      }
      if (sql.startsWith("SELECT id, orcamento_id") && sql.includes("FROM admhomefinance.lancamentos_cartao")) {
        return result(historico.filter((registro) => registro.id_usuario === params[0])
          .map((registro) => ({ ...registro, data: new Date(registro.data) })));
      }
      if (sql.startsWith("UPDATE admhomefinance.lancamentos_cartao SET")) {
        const [orcamento, cartao, categoria, descricao, complemento, valor, data, mes, tipo, parcela, total, id] = params;
        const registro = historico.find((item) => item.id === String(id));
        Object.assign(registro, {
          orcamento_id: String(orcamento), cartao_id: String(cartao), categoria_id: String(categoria),
          descricao, complemento, valor, data, mes_referencia: mes,
          tipo_recorrencia: tipo, parcela_atual: parcela, total_parcelas: total
        });
        return result([{ id }]);
      }
      if (sql.includes("lancamentos_cartao_meses")) {
        return result();
      }
      assert.fail(`Consulta inesperada nos testes: ${sql}`);
    }
  };
  pool.query = client.query;
  t.mock.method(repository, "beginTransaction", async () => client);
  t.mock.method(repository, "acquireUserLock", async () => {});
  t.mock.method(repository, "commitTransaction", async () => {});
  t.mock.method(repository, "rollbackTransaction", async () => {});
  t.mock.method(repository, "releaseClient", () => {});
  t.mock.method(repository, "insertLancamentoCartao", async (_client, lancamento) => {
    gravacoes.push(lancamento);
    const id = String(44 + gravacoes.length);
    historico.push({
      id, id_usuario: lancamento.userId, cartao_id: String(lancamento.cartaoId),
      orcamento_id: String(lancamento.orcamentoId), mes_referencia: lancamento.mesReferencia,
      tipo_recorrencia: lancamento.tipoRecorrencia, data: lancamento.data, valor: lancamento.valor,
      categoria_id: String(lancamento.categoriaId), descricao: lancamento.descricao,
      complemento: lancamento.complemento
    });
    return result([{ id }]);
  });
  t.mock.method(repository, "insertDespesa", async (_client, despesa) => despesasCriadas.push(despesa));
  return { orcamentos, faturasFechadas, historico, gravacoes, despesasCriadas };
};

const chamar = async (action, body, id) => {
  const res = {
    statusCode: 200,
    status(value) { this.statusCode = value; return this; },
    sendStatus(value) { this.status(value); },
    json(value) { this.body = value; }
  };
  await controller[action]({ user: { id: userId }, body, params: { id } }, res);
  return { status: res.statusCode, body: res.body };
};

test("cria uma compra eventual de dezembro na fatura de janeiro e lista a data original", async (t) => {
  const { historico, gravacoes } = setup(t);
  const registrosAnteriores = structuredClone(historico);

  assert.equal((await chamar("createLancamentoCartao", compra)).status, 201);
  assert.equal(gravacoes[0].data, "2026-12-17");
  assert.equal(gravacoes[0].orcamentoId, orcamento2027);
  assert.equal(gravacoes[0].mesReferencia, 1);
  const { body } = await chamar("listLancamentosCartao");
  const lancamento = body.find(({ id }) => id === "45");
  assert.equal(lancamento.descricao, compra.descricao);
  assert.equal(lancamento.data, "2026-12-17");
  assert.equal(lancamento.orcamentoId, String(orcamento2027));
  assert.equal(lancamento.mesReferencia, "Janeiro");
  assert.deepEqual(historico.slice(0, -1), registrosAnteriores);
});

test("edita a data e depois a descrição do mesmo eventual na fatura de janeiro", async (t) => {
  const { historico } = setup(t);
  const demaisRegistros = structuredClone(historico.filter(({ id }) => id !== "42"));

  assert.equal((await chamar("updateLancamentoCartao", compra, "42")).status, 204);
  const editarDescricao = { ...compra, descricao: "Descrição revisada", tipoRecorrencia: undefined };
  assert.equal((await chamar("updateLancamentoCartao", editarDescricao, "42")).status, 204);
  const lancamento = historico.find(({ id }) => id === "42");
  assert.equal(lancamento.data, "2026-12-17");
  assert.equal(lancamento.descricao, "Descrição revisada");
  assert.equal(lancamento.cartao_id, "2");
  assert.equal(lancamento.orcamento_id, "27");
  assert.equal(lancamento.mes_referencia, 1);
  assert.deepEqual(historico.filter(({ id }) => id !== "42"), demaisRegistros);
});

test("rejeita datas e destinos fora da exceção sem alterar o histórico", async (t) => {
  const { historico, orcamentos, gravacoes } = setup(t);
  const registrosAnteriores = structuredClone(historico);
  const casos = [
    { data: "2026-12-00" }, { data: "2026-12-32" }, { data: "17/12/2026" }, { data: "2026-11-17" },
    { mesReferencia: "Fevereiro" }, { orcamentoId: 28 }, { orcamentoId: 29 }, { orcamentoId: 37 },
    { tipoRecorrencia: "FIXO" }, { tipoRecorrencia: "PARCELADO" }
  ];
  for (const invalido of casos) {
    assert.equal((await chamar("createLancamentoCartao", { ...compra, ...invalido })).status, 400, JSON.stringify(invalido));
  }
  orcamentos.find(({ id }) => id === orcamento2027).meses = [2];
  assert.equal((await chamar("createLancamentoCartao", compra)).status, 400);
  assert.equal(gravacoes.length, 0);
  assert.deepEqual(historico, registrosAnteriores);
});

test("rejeita a exceção em fatura de destino fechada na criação e na edição", async (t) => {
  const { historico, faturasFechadas, gravacoes } = setup(t);
  const registrosAnteriores = structuredClone(historico);
  faturasFechadas.add(`${userId}:2:${orcamento2027}:1`);

  for (const [action, id] of [["createLancamentoCartao"], ["updateLancamentoCartao", "42"]]) {
    const resposta = await chamar(action, compra, id);
    assert.equal(resposta.status, 400);
    assert.match(resposta.body.error, /Fatura fechada.*Janeiro\/2027/);
  }
  assert.equal(gravacoes.length, 0);
  assert.deepEqual(historico, registrosAnteriores);
});

test("a edição pela exceção preserva a fatura e exige um eventual já gravado", async (t) => {
  const { historico } = setup(t);
  const registrosAnteriores = structuredClone(historico);

  for (const id of ["41", "43", "44"]) {
    assert.equal((await chamar("updateLancamentoCartao", compra, id)).status, 400);
  }
  assert.equal((await chamar("updateLancamentoCartao", { ...compra, cartaoId: 4 }, "42")).status, 400);
  assert.equal((await chamar("updateLancamentoCartao", { ...compra, tipoRecorrencia: "FIXO" }, "42")).status, 400);
  assert.equal((await chamar("updateLancamentoCartao", compra, "999")).status, 400);
  assert.equal((await chamar("updateLancamentoCartao", { ...compra, data: "2027-01-05" }, "999")).status, 404);
  assert.deepEqual(historico, registrosAnteriores);
});

test("preserva criação e edição de mesmo ano para eventuais, fixos e parcelas", async (t) => {
  const { historico, gravacoes } = setup(t);
  const compraJaneiro = { ...compra, data: "2027-01-17" };

  assert.equal((await chamar("createLancamentoCartao", compraJaneiro)).status, 201);
  assert.equal(gravacoes[0].data, "2027-01-17");
  for (const id of ["42", "43", "44"]) {
    const lancamento = historico.find((item) => item.id === id);
    const compraEditada = { ...compraJaneiro, tipoRecorrencia: undefined };
    const tipoOriginal = lancamento.tipo_recorrencia;
    assert.equal((await chamar("updateLancamentoCartao", compraEditada, id)).status, 204);
    assert.equal(lancamento.tipo_recorrencia, tipoOriginal);
  }
  const parcela = historico.find(({ id }) => id === "44");
  assert.equal(parcela.parcela_atual, 1);
  assert.equal(parcela.total_parcelas, 2);
});

test("o lote mantém a validação de mesmo ano e as datas dos fixos", async (t) => {
  const { gravacoes } = setup(t);
  assert.equal((await chamar("createLancamentosCartaoBatch", [compra])).status, 400);
  assert.equal(gravacoes.length, 0);

  const fixos = [
    { ...compra, tipoRecorrencia: "FIXO", data: "2027-01-17" },
    { ...compra, tipoRecorrencia: "FIXO", data: "2027-02-17", mesReferencia: "Fevereiro" }
  ];
  assert.equal((await chamar("createLancamentosCartaoBatch", fixos)).status, 201);
  assert.deepEqual(gravacoes.map(({ data, mesReferencia }) => [data, mesReferencia]), [["2027-01-17", 1], ["2027-02-17", 2]]);
});

test("o parcelamento mantém a data da compra e distribui as parcelas entre orçamentos", async (t) => {
  const { gravacoes, despesasCriadas, faturasFechadas } = setup(t);
  const parcelamento = {
    orcamentoInicialId: orcamento2026, cartaoId: 2, categoriaId: 3, descricao: "Compra parcelada",
    valorTotal: 120, data: "2026-11-30", mesReferenciaInicial: "Dezembro", qtdParcelas: 2
  };
  assert.equal((await chamar("createParcelamentoCartao", parcelamento)).status, 400);
  assert.equal(gravacoes.length, 0);
  faturasFechadas.delete(`${userId}:2:${orcamento2026}:12`);
  const { status } = await chamar("createParcelamentoCartao", parcelamento);
  assert.equal(status, 201);
  assert.deepEqual(gravacoes.map(({ data, orcamentoId, mesReferencia, valor }) => [data, orcamentoId, mesReferencia, valor]), [
    ["2026-11-30", orcamento2026, 12, 60], ["2026-11-30", orcamento2027, 1, 60]
  ]);
  assert.deepEqual(despesasCriadas.map(({ orcamentoId, mesReferencia }) => [orcamentoId, mesReferencia]), [[orcamento2026, 12], [orcamento2027, 1]]);
});
