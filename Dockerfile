# One container runs the whole product: the Next.js web app on $PORT (default 3000) and the
# Express API on port 4000 behind it, inside the container. Only the web port needs to be published.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci
COPY . .
RUN npm run build
# Download the embedding model at build time so the first question never waits on the network.
RUN MODEL_CACHE_DIR=/app/models node -e "import('@xenova/transformers').then(async t => { t.env.cacheDir = '/app/models'; const p = await t.pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2'); await p(['warm up'], { pooling: 'mean', normalize: true }); console.log('model cached'); })" \
  && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    API_PORT=4000 \
    DATA_DIR=/data \
    MODEL_CACHE_DIR=/app/models \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app /app
RUN mkdir -p /data && chown -R node:node /data /app/models /app/web/.next
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["npm", "start"]
