#!/usr/bin/env bash
set -euo pipefail

cleanup() {
  local status=$?
  trap - EXIT
  echo "Removendo banco e container de testes..."
  if ! docker compose -p finance-developer-pj-e2e -f docker-compose.test.yml down --volumes; then
    echo "Não foi possível remover os recursos de testes." >&2
    if [ "$status" -eq 0 ]; then
      status=1
    fi
  fi
  exit "$status"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "Removendo recursos de testes de uma execução anterior..."
docker compose -p finance-developer-pj-e2e -f docker-compose.test.yml down --volumes

echo "Iniciando PostgreSQL de testes..."
docker compose -p finance-developer-pj-e2e -f docker-compose.test.yml up -d --wait --wait-timeout 60 db-test

echo "Aplicando migrations..."
NODE_ENV=test npx ts-node -r tsconfig-paths/register scripts/reset-test-db.ts

echo "Executando testes e2e..."
npm run test:e2e:run -- "$@"
