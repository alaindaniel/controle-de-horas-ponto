#!/bin/bash
set -euo pipefail

BACKUP_DIR="/home/alain/backups/controle-de-horas-ponto"
DB_SOURCE="/home/alain/controle-de-horas-ponto/data/ponto.db"
DATE=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="${BACKUP_DIR}/ponto_backup_${DATE}.db"

mkdir -p "${BACKUP_DIR}"

if [ -f "${DB_SOURCE}" ]; then
    if command -v sqlite3 >/dev/null 2>&1; then
        sqlite3 "${DB_SOURCE}" ".backup '${BACKUP_FILE}'"
    else
        cp "${DB_SOURCE}" "${BACKUP_FILE}"
        if [ -f "${DB_SOURCE}-wal" ]; then
            cp "${DB_SOURCE}-wal" "${BACKUP_FILE}-wal"
        fi
    fi

    gzip -f "${BACKUP_FILE}"
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Backup concluido com sucesso: ${BACKUP_FILE}.gz"

    # Retencao de 30 dias
    find "${BACKUP_DIR}" -name "ponto_backup_*.db.gz" -type f -mtime +30 -delete
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Rotina de retencao de 30 dias executada."
else
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] AVISO: Banco de dados ${DB_SOURCE} nao encontrado."
fi
