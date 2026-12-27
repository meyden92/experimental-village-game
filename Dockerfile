# Webseite des Spiels, siehe docs/veroeffentlichen.md
FROM node:22-slim AS build
WORKDIR /game
COPY package.json package-lock.json ./
RUN npm ci

# Die Kacheln stehen nicht in main, sondern als Archiv im Branch welt-daten.
ARG WORLD_COMMIT=ce08a09acf3ceb3bbfa07a4c0c41125f29ed024f
ARG WORLD_SHA256=8c8ed90a3014d1178512fc421a4f62f8ff5601c89fd8edc9bed310569123bc86
ADD --checksum=sha256:${WORLD_SHA256} https://raw.githubusercontent.com/meyden92/experimental-village-game/${WORLD_COMMIT}/world.tar.gz /tmp/world.tar.gz
RUN mkdir -p public/world && tar -xzf /tmp/world.tar.gz -C public/world && rm /tmp/world.tar.gz && test -f public/world/index.json

# Das Packen dauert Minuten. Es steht vor dem übrigen Code, damit Docker es nur bei neuen Bildern wiederholt.
COPY tsconfig.json ./
COPY public ./public
COPY tools ./tools
COPY src/core/texture-sets.ts ./src/core/texture-sets.ts
# Danach verlustfrei für den Weg zum Browser packen, die höchste Stufe rechnet dafür länger.
ENV UV_THREADPOOL_SIZE=8
RUN npm run textures && node tools/compress.ts public/packed 11

COPY . .
# Der Ortsplan entsteht aus den Kacheln, wie bei npm run update.
RUN npm run map && npm run build && node tools/compress.ts dist 9

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /game/dist /srv
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD wget -qO /dev/null http://127.0.0.1/ || exit 1
