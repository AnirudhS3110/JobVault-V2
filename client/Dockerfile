# The website as static files, served by Caddy, which also gets the HTTPS certificate and passes /api
# to the API. Started by deploy/compose.yml, which also gives the build the "extension" folder.

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# The public website, where signing out goes. Empty: to /login.
ARG WEBSITE_URL=
RUN VITE_WEBSITE_URL="$WEBSITE_URL" npm run build

# The browser extension people download from the site. It talks to one address only, so it is built for
# this site's.
FROM node:24-bookworm-slim AS extension
WORKDIR /extension
COPY --from=extension-source package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --from=extension-source tsconfig.json THIRD_PARTY_NOTICES.md ./
COPY --from=extension-source scripts ./scripts
COPY --from=extension-source public ./public
COPY --from=extension-source src ./src
ARG SITE_ADDRESS=localhost
RUN JOBVAULT_URL="https://$SITE_ADDRESS" npm run package

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
COPY --from=extension /extension/jobvault-extension.zip /srv/downloads/
