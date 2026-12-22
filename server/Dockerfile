# Two images from one code base:
#   worker (the default)  opens job pages in its own Chromium, reads them with Gemini, reads resumes and
#                         finds matches
#   api                   the Express server. It never opens a page, so it has no Chromium and no
#                         matching model
#
# Development, the worker only:  docker compose --env-file server/.env --profile worker up -d --build worker
# The whole app:                 see deploy/compose.yml

FROM node:24-bookworm-slim AS compile
WORKDIR /app
# The matching model runs on the processor: leave out the graphics card files (about 480 MB).
ENV ONNXRUNTIME_NODE_INSTALL=skip
# The tests' MongoDB (about 160 MB) is not needed in an image.
ENV MONGOMS_DISABLE_POSTINSTALL=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY scripts ./scripts
RUN npm run build

FROM compile AS api-files
RUN npm prune --omit=dev \
  && rm -rf node_modules/@huggingface node_modules/onnxruntime-* node_modules/playwright node_modules/playwright-core node_modules/sharp node_modules/@img

FROM node:24-bookworm-slim AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=api-files /app/node_modules ./node_modules
COPY --from=api-files /app/dist ./dist
COPY package.json ./
USER node
CMD ["node", "dist/server.js"]

FROM compile AS worker-files
# In production the worker never downloads the matching model, so it is part of the image.
RUN npm run model:download
# What only other systems or browsers need.
RUN npm prune --omit=dev \
  && rm -rf node_modules/onnxruntime-web node_modules/onnxruntime-node/bin/napi-v6/darwin node_modules/onnxruntime-node/bin/napi-v6/win32

# Keep this stage last: a build without a target makes the worker.
FROM node:24-bookworm-slim AS worker
ENV NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
COPY --from=worker-files /app/node_modules ./node_modules
# Full Chromium of exactly the version that Playwright expects, with the system libraries it needs.
RUN npx playwright install --with-deps --no-shell chromium && rm -rf /var/lib/apt/lists/* /root/.npm
COPY --from=worker-files /app/dist ./dist
COPY --from=worker-files /app/.models ./.models
COPY package.json ./
USER node
CMD ["node", "dist/workers/extraction.worker.js"]
