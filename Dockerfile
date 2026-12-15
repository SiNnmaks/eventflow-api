FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
COPY packages/ ./packages/
RUN npm ci
COPY tsconfig.json ./
COPY src/ ./src/
RUN npm run build
RUN npm prune --omit=dev

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
USER node
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/packages/booking-engine/package.json ./packages/booking-engine/package.json
COPY --from=builder --chown=node:node /app/packages/booking-engine/dist ./packages/booking-engine/dist
COPY --chown=node:node migrations/ ./migrations/
COPY --chown=node:node scripts/docker-entrypoint.sh ./scripts/docker-entrypoint.sh
COPY --chown=node:node package.json ./package.json
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
ENTRYPOINT ["/app/scripts/docker-entrypoint.sh"]
