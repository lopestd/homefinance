# Data de lançamento eventual de cartão na virada do ano

**Status** — Especificação para implementação.

## Objetivo e escopo

Permitir que uma compra eventual de **17/12/2026** seja registrada na fatura aberta de **janeiro/2027**, com a data original da compra. Na tela Cartões, o usuário seleciona manualmente o orçamento 2027 e a fatura de janeiro. A abertura da tela, a seleção inicial e a navegação entre orçamentos seguem o fluxo atual.

A implementação se limita à validação de data na criação individual e na edição de lançamentos eventuais na aplicação web. A API continua usando o `orcamentoId` e o `mesReferencia` enviados pelo formulário para identificar a fatura. O banco já armazena o destino e a data da compra em colunas distintas. A entrega consiste em código e testes, sem migração, atualização em massa ou reclassificação do histórico. [Formulário de Cartões](../../frontend/src/pages/CartaoPage.jsx) · [Modelo do banco](../../database/schema/2026-06-29_001_latest.sql#L372)

## Comportamento atual

`assertOrcamentoByAnoMes` extrai o ano de `data` e exige que ele coincida com o ano do orçamento informado. Ao receber `2026-12-17` para janeiro/2027, a consulta não encontra a combinação e retorna HTTP `400`. A função também atende à criação em lote e à edição, por isso a nova condição precisa ser habilitada somente nos pontos previstos nesta especificação. [Validação atual](../../backend/src/services/batchCreateService.js#L43)

## Regra de aceitação

O caminho atual de validação para lançamentos com data e orçamento do mesmo ano continua sendo aplicado. Quando o ano da data for diferente do ano do orçamento, aceitar o lançamento apenas se todas as condições abaixo forem atendidas.

1. A operação é uma criação individual com tipo `EVENTUAL` ou a edição de um registro cujo tipo gravado e tipo resultante são `EVENTUAL`. Se a edição omitir o tipo, usar o tipo gravado, conforme a regra atual.
2. `data` é uma data civil válida no formato `YYYY-MM-DD` e está em dezembro. O destino tem `mesReferencia` igual a janeiro e o ano do orçamento é exatamente o ano da data mais um.
3. O orçamento pertence ao usuário, janeiro está cadastrado nele e a fatura de janeiro do cartão está aberta. Aplicar a verificação de fatura aberta ao novo caminho, com a chave formada pelo cartão, pelo orçamento e pelo mês.
4. Em uma edição que usa a nova regra, o destino corresponde ao cartão, orçamento e mês do registro existente. A correção de data atua sobre o próprio registro de janeiro e não transfere lançamentos históricos entre faturas.

Para a compra do exemplo, persistir `data = 2026-12-17`, `orcamento_id` correspondente a 2027 e `mes_referencia = 1`. O tipo eventual e o valor informado são gravados pelas rotinas existentes. O fechamento de dezembro caracteriza o cenário de uso. A validação da nova regra consulta a fatura de destino.

## Sequência de alterações

### Etapa 1 — Registrar o comportamento atual em teste

1. Preparar dados de teste para um usuário, um cartão, dezembro/2026 fechado e janeiro/2027 cadastrado e aberto. Incluir lançamentos eventuais, fixos e parcelados já existentes nos dois orçamentos.
2. Demonstrar que a criação individual com data `2026-12-17` e destino janeiro/2027 retorna `400` antes da correção. Registrar também os resultados dos casos atuais de mesmo ano, lote e parcelamento para comparação após a mudança.

### Etapa 2 — Implementar a validação no serviço

1. Em `assertOrcamentoByAnoMes`, manter o vínculo atual entre usuário, orçamento e mês. Habilitar a busca pelo ano seguinte somente para as operações autorizadas e para a combinação data válida em dezembro e referência em janeiro. Comparar ano, mês e dia como data civil, sem converter a data original para outro fuso ou reescrevê-la.
2. Quando a consulta aceitar o ano seguinte, reaproveitar `assertFaturasAbertas` para verificar o cartão, o orçamento e o mês de destino. Usar o tratamento HTTP `400` já adotado pelo serviço para data, destino ou estado da fatura inválidos.
3. Em `createLancamentoCartao`, habilitar a nova validação quando o tipo normalizado for `EVENTUAL`. Executar a validação antes do `INSERT`, dentro da transação e do bloqueio por usuário existentes.
4. Em `updateLancamentoCartao`, ler o tipo e o destino gravados na consulta do registro do usuário. Calcular o tipo resultante com a regra atual e habilitar a exceção somente se o registro e o resultado forem eventuais e o destino coincidir. Preservar a ordem das respostas de validação e de registro inexistente, com `400` para referências inválidas e `404` quando a identificação do registro não corresponder a um lançamento do usuário e as demais validações passarem. Validar antes de atualizar o registro ou seus meses vinculados.
5. Em `createLancamentosCartaoBatch`, continuar chamando a validação pela regra de mesmo ano. A rota dedicada de parcelamento conserva sua própria validação, o cálculo das parcelas e o uso da data original. A geração de datas dos fixos continua aplicando a regra já documentada. [Serviço de lançamentos](../../backend/src/services/batchCreateService.js) · [Regras de data dos cartões](../REGRAS_DE_NEGOCIO.md#data)

### Etapa 3 — Executar os testes de aceitação e regressão

Adicionar `backend/tests/lancamentosCartaoData.test.js` com testes do serviço, executáveis com `node --test backend/tests/lancamentosCartaoData.test.js` a partir da raiz do projeto. Usar dados isolados para a conferência pela interface web.

| Caso | Resultado esperado |
| --- | --- |
| Criar eventual em 17/12/2026 para janeiro/2027 aberto | HTTP `201`. A consulta retorna a data `2026-12-17`, janeiro como mês de referência e o identificador do orçamento 2027. |
| Editar a data de um eventual de janeiro/2027 para 17/12/2026 | HTTP `204`. O registro mantém o mesmo ID e a mesma fatura. Uma edição posterior, como a alteração da descrição, continua aceitando a data de dezembro. |
| Criar e editar eventual com data e orçamento do mesmo ano | O fluxo mantém os resultados atuais. |
| Informar `2026-12-32`, data de novembro, fevereiro como destino ou um ano além do seguinte | HTTP `400` ao tentar usar a exceção, sem gravar ou modificar o lançamento. |
| Usar orçamento de outro usuário, orçamento ausente ou orçamento sem janeiro | HTTP `400`, sem gravação. |
| Usar janeiro/2027 fechado como destino do novo caso | HTTP `400`. O estado e os lançamentos da fatura permanecem intactos. |
| Tentar transferir um registro entre faturas ou converter um fixo ou parcelado em eventual para usar a nova regra | A nova condição não é habilitada. A validação de mesmo ano continua aplicável. |
| Criar fixos em lote, criar parcelamento entre dois orçamentos e editar registros existentes pelos fluxos atuais | Os resultados são iguais aos anteriores à alteração. As datas projetadas dos fixos e a data original das parcelas seguem as regras vigentes. |
| Salvar pela tela após selecionar manualmente janeiro/2027 | O lançamento aparece em janeiro/2027 com a data de dezembro. A sincronização existente atualiza a despesa vinculada a janeiro/2027. A fatura e a despesa vinculada a dezembro/2026 não são alteradas pela operação. |
| Comparar registros históricos antes e depois dos testes | Fora do eventual explicitamente editado, os registros de referência mantêm suas datas, valores, tipos e vínculos. |

## Arquivos previstos para a implementação

| Arquivo | Alteração |
| --- | --- |
| [`backend/src/services/batchCreateService.js`](../../backend/src/services/batchCreateService.js) | Ajustar a validação e seus pontos de chamada na criação individual e na edição. Reutilizar a validação de fatura aberta no novo caso. |
| `backend/tests/lancamentosCartaoData.test.js` | Adicionar testes para a virada de ano, as recusas da exceção e a regressão dos fluxos existentes. |

As rotas, os campos enviados ao servidor e a estrutura do banco já comportam a operação. A conferência pela interface utiliza o formulário e a sincronização existentes. [Rotas de cartão](../../backend/src/routes/lancamentosCartaoRoutes.js) · [Salvamento e sincronização](../../frontend/src/pages/CartaoPage.jsx#L1066)

## Conclusão e critérios de entrega

A alteração estará concluída quando os testes automatizados passarem e o cenário for confirmado pela interface em uma base de teste. O registro de exemplo deve aparecer em janeiro/2027 com a data **17/12/2026**, a despesa deve refletir a fatura de janeiro e os dados de dezembro devem permanecer iguais aos da conferência anterior. A comparação dos fluxos de fixos e parcelados e dos registros históricos deve confirmar os mesmos resultados da linha de base. Com essas evidências, a atualização pode ser entregue pelo fluxo normal de publicação do backend, sem etapa de migração.
