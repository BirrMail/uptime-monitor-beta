# Uptime Monitor — dedicated Hostless container (22 Rojab 1448 AH). BismiLLAH.
# Zero-runtime-dep server; `pg` is installed at build time only for the optional
# supabase plane (UPTIME_BAAS_PROVIDER=supabase). Default plane: coslayer.
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 NODE_OPTIONS=--max-old-space-size=128
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund >/dev/null 2>&1
COPY src ./src
COPY vendor ./vendor
COPY docs ./docs
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" || exit 1
CMD ["node", "src/server.mjs"]
