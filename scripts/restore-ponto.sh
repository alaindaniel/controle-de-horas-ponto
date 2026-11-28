#!/bin/bash
set -euo pipefail

BACKUP_DIR="/home/alain/backups/controle-de-horas-ponto"
PROJECT_DIR="/home/alain/controle-de-horas-ponto"
DB_TARGET="${PROJECT_DIR}/data/ponto.db"

BACKUP_FILE="${1:-}"

if [ -z "${BACKUP_FILE}" ]; then
    # Pega o backup mais recente se nenhum arquivo for passado
    BACKUP_FILE=$(find "${BACKUP_DIR}" -name "ponto_backup_*.db.gz" -type f | sort | tail -n 1)
fi

if [ -z "${BACKUP_FILE}" ] || [ ! -f "${BACKUP_FILE}" ]; then
    echo "ERRO: Arquivo de backup não encontrado: ${BACKUP_FILE}"
    echo "Uso: $0 [/caminho/para/arquivo_backup.db.gz]"
    exit 1
fi

echo "=== INICIANDO RESTAURAÇÃO DO BANCO DE DADOS ==="
echo "Arquivo de backup: ${BACKUP_FILE}"
echo "Destino: ${DB_TARGET}"

echo "1. Parando container Docker..."
cd "${PROJECT_DIR}"
docker compose down

echo "2. Restaurando banco de dados..."
# Remove banco atual e arquivos WAL/SHM
rm -f "${DB_TARGET}" "${DB_TARGET}-wal" "${DB_TARGET}-shm"

# Descompacta o backup
gzip -dc "${BACKUP_FILE}" > "${DB_TARGET}"
chmod 664 "${DB_TARGET}"

echo "3. Reiniciando container Docker..."
docker compose up -d

echo "=== RESTAURAÇÃO CONCLUÍDA COM SUCESSO! ==="
