# Baut die App und packt ins Image nur, was der Server zum Laufen braucht.
# Gestartet wird es mit compose.yaml. Die Anleitung steht in docs/etappe-5.md.

FROM node:26-slim AS pakete
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/import/package.json packages/import/
COPY packages/spiel/package.json packages/spiel/

FROM pakete AS bau
RUN npm ci
COPY tsconfig.base.json ./
COPY scripts scripts
COPY packages packages
COPY apps apps
RUN npm run build

# Die Pakete der Oberfläche stecken schon in den gebauten Dateien.
FROM pakete AS laufzeit
RUN npm ci --omit=dev --workspace=@app/server

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production
RUN mkdir daten && chown node:node daten
COPY --from=laufzeit /app/node_modules node_modules
COPY --from=bau /app/apps/server/dist apps/server/dist
COPY --from=bau /app/apps/web/dist apps/web/dist
COPY package.json ./
COPY config config
USER node
EXPOSE 3000
HEALTHCHECK --start-period=30s --start-interval=1s CMD ["node", "-e", \
  "fetch('http://127.0.0.1:3000/api/info').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/server/dist/main.mjs"]
