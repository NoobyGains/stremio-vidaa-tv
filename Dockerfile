# Self-host the VIDAA Stremio build (README "Method 3").
# Builds the site from upstream/ + patches/, then serves it on port 8000.
FROM node:22-alpine

WORKDIR /site

COPY package.json package-lock.json ./
RUN npm ci --no-fund --no-audit

COPY . .
# Set to "off" to ignore URL parameters that change settings (see README, Method 4).
ARG VIDAA_URL_SETTINGS=on
RUN VIDAA_URL_SETTINGS=$VIDAA_URL_SETTINGS node scripts/build.mjs

EXPOSE 8000
CMD ["npx", "serve", "app", "-l", "8000", "--no-clipboard"]
