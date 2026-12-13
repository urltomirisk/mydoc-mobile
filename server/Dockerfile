# Сборка из КОРНЯ репозитория:  docker build -f server/Dockerfile -t mydoc-proxy .
# Запуск:  docker run --env-file server/.env -p 8787:8787 mydoc-proxy
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY server/package.json server/package-lock.json server/.npmrc ./server/
RUN cd server && npm ci --omit=dev --no-audit --no-fund
COPY server/src ./server/src
COPY server/tsconfig.json ./server/
# общая бизнес-логика приложения и сервера
COPY src/domain ./src/domain
WORKDIR /app/server
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8787/health || exit 1
CMD ["node", "--import", "tsx", "src/index.ts"]
