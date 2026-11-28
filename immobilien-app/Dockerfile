# Container für die Immobilien-App (Server + Oberfläche). Bauen aus dem Ordner immobilien-app/.
FROM node:22.20.0-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

# Erst nur die Paketlisten → schnelleres Neubauen bei Code-Änderungen
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci --omit=dev && npm cache clean --force

COPY server/src server/src
COPY prototype prototype

# Datenordner (Datenbank, Originale, Backups) gehört dem Benutzer "node", nicht root
RUN mkdir -p /data && chown node:node /data
USER node

ENV HOST=0.0.0.0 \
    PORT=3000 \
    DB_PATH=/data/immo.db \
    ORIGINALS_DIR=/data/originals \
    BACKUP_DIR=/data/backups

WORKDIR /app/server
EXPOSE 3000
CMD ["node", "src/server.js"]
