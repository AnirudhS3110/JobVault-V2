# The background worker: opens job pages in its own Chromium, reads them with Gemini, reads resumes
# and finds matches. The API does not need this image: it never opens a page.
#
# From the repository root:  docker compose --env-file server/.env --profile worker up -d --build worker

FROM node:24-bookworm-slim AS build
WORKDIR /app
# The matching model runs on the processor: leave out the graphics card files (about 480 MB).
ENV ONNXRUNTIME_NODE_INSTALL=skip
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY scripts ./scripts
# In production the worker never downloads the matching model, so it is part of the image.
RUN npm run build && npm run model:download
# What only other systems or browsers need.
RUN npm prune --omit=dev \
  && rm -rf node_modules/onnxruntime-web node_modules/onnxruntime-node/bin/napi-v6/darwin node_modules/onnxruntime-node/bin/napi-v6/win32

FROM node:24-bookworm-slim
ENV NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
# Full Chromium of exactly the version that Playwright expects, with the system libraries it needs.
RUN npx playwright install --with-deps --no-shell chromium && rm -rf /var/lib/apt/lists/* /root/.npm
COPY --from=build /app/dist ./dist
COPY --from=build /app/.models ./.models
COPY package.json ./
USER node
CMD ["node", "dist/workers/extraction.worker.js"]
