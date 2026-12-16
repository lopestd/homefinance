#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${SCRIPT_DIR}/docker-compose.local.yml"
ENV_FILE="${SCRIPT_DIR}/.env.docker.local"
ENV_EXAMPLE="${SCRIPT_DIR}/.env.docker.local.example"
APP_VERSION="$(node -e 'process.stdout.write(require(process.argv[1]).version)' "${PROJECT_ROOT}/frontend/package.json")"

if [[ -z "${APP_VERSION}" ]]; then
  echo "Nao foi possivel ler a versao em frontend/package.json."
  exit 1
fi

ACTION="${1:-up}"

if [[ "${ACTION}" != build && ! -f "${ENV_FILE}" ]]; then
  cp "${ENV_EXAMPLE}" "${ENV_FILE}"
  echo "Arquivo .env criado em: ${ENV_FILE}"
  echo "Edite as variaveis de banco/JWT e execute novamente."
  exit 1
fi

run_compose() {
  APP_VERSION="${APP_VERSION}" docker compose -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" "$@"
}

build_local() (
  local base_image="${HOMEFINANCE_LOCAL_BASE_IMAGE:-homefinance-local-base:local}"
  local seed npm_cache builder

  npm_cache="$(npm config get cache)/_cacache"
  if [[ ! -d "${npm_cache}" ]]; then
    echo "Cache npm local ausente: ${npm_cache}." >&2
    return 1
  fi

  if [[ -z "${HOMEFINANCE_LOCAL_BASE_IMAGE:-}" ]] && ! docker image inspect "${base_image}" >/dev/null 2>&1; then
    seed="$(docker image ls --filter 'reference=homefinance-local:*' --format '{{.Repository}}:{{.Tag}}')"
    seed="${seed%%$'\n'*}"
    if [[ -z "${seed}" ]]; then
      echo "Nenhuma imagem HomeFinance local. Importe uma base com docker load e indique HOMEFINANCE_LOCAL_BASE_IMAGE." >&2
      return 1
    fi
    docker image tag "${seed}" "${base_image}"
  fi
  if ! docker image inspect "${base_image}" >/dev/null; then
    echo "Imagem base indisponível no Docker local: ${base_image}." >&2
    return 1
  fi

  builder="$(docker context show)"
  docker buildx build --builder "${builder}" --pull=false --load --network none --progress plain \
    --build-context "npm_cache=${npm_cache}" \
    --build-arg "HOMEFINANCE_BASE_IMAGE=${base_image}" \
    --build-arg "APP_VERSION=${APP_VERSION}" \
    --tag "homefinance-local:${APP_VERSION}" \
    --file "${SCRIPT_DIR}/Dockerfile" "${PROJECT_ROOT}"
)

start_local() {
  local host_port
  host_port="$(grep -E '^HOST_PORT=' "${ENV_FILE}" | tail -n 1 | cut -d '=' -f2- || true)"
  run_compose up -d --no-build --pull never "$@"
  echo "HomeFinance local disponível em http://localhost:${host_port:-3000}"
}

case "${ACTION}" in
  build)
    build_local
    ;;
  up)
    build_local
    start_local
    ;;
  down)
    run_compose down
    echo "HomeFinance local parado."
    ;;
  restart)
    build_local
    start_local --force-recreate
    ;;
  logs)
    run_compose logs -f
    ;;
  status)
    run_compose ps
    ;;
  *)
    echo "Uso: $0 [build|up|down|restart|logs|status]"
    exit 1
    ;;
esac
