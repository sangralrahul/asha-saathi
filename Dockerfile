# Asha Saathi — the server has no npm dependencies, so there is nothing to install.
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production \
    TZ=Asia/Kolkata \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/app/data

COPY --chown=node:node package.json ./
COPY --chown=node:node server ./server
COPY --chown=node:node public ./public
RUN mkdir -p /app/data && chown node:node /app/data

USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "server/server.js"]
