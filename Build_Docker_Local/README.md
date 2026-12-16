# Build_Docker_Local

Configuração Docker local do HomeFinance sem usar `build_docker`.

## Escopo

- Somente aplicação: backend + frontend na mesma imagem.
- Banco de dados **não** é criado aqui.
- O backend conecta em um banco externo já existente via variáveis de ambiente.

## Arquivos

- `Dockerfile`: compila o frontend e empacota o backend usando uma imagem base local.
- `docker-compose.local.yml`: sobe apenas o serviço `homefinance-local`.
- `.env.docker.local.example`: template de variáveis obrigatórias.
- `homefinance_local.sh`: script facilitado para subir/parar/ver logs/status.

## Base e dependências locais

O script reserva a imagem `homefinance-local-base:local` a partir de uma imagem
HomeFinance que já esteja na máquina. Essa base é reutilizada nos próximos
builds. Em outra máquina, importe uma imagem base compatível com `docker load`
e informe sua tag com `HOMEFINANCE_LOCAL_BASE_IMAGE`. A base precisa ter Node e
npm e, se o Argon2 exigir compilação, os cabeçalhos do Node e o compilador.

O build usa os pacotes presentes no cache npm do host e executa sem rede.
Se uma dependência nova causar `ENOTCACHED`, abasteça o cache npm do host
em um ambiente com acesso ao registry npm antes de repetir o build.

## Como executar (script facilitado)

1. Executar (na raiz do projeto):

```bash
./Build_Docker_Local/homefinance_local.sh up
```

2. Na primeira execução, o script cria `Build_Docker_Local/.env.docker.local` automaticamente e encerra.

3. Ajustar os valores de banco e JWT nesse arquivo e executar novamente:

```bash
./Build_Docker_Local/homefinance_local.sh build
./Build_Docker_Local/homefinance_local.sh up
```

4. Acessar:

`http://localhost:<HOST_PORT>` (ex.: `http://localhost:3001`)

## Comandos do script

```bash
./Build_Docker_Local/homefinance_local.sh up
./Build_Docker_Local/homefinance_local.sh down
./Build_Docker_Local/homefinance_local.sh restart
./Build_Docker_Local/homefinance_local.sh logs
./Build_Docker_Local/homefinance_local.sh status
```

`build` gera a imagem sem iniciar o serviço. `up` e `restart` só sobem a
aplicação depois de concluir o build local.

## Observações

- O frontend é servido pelo backend em produção.
- As chamadas da UI usam `/api`, então frontend e backend funcionam no mesmo host/porta.
- A porta externa é controlada por `HOST_PORT` no `.env.docker.local`.
