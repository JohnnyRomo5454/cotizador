# One image with the API, the web app and the PDF renderer. PostgreSQL runs apart.
# See docs/install.md.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY . .
RUN npm ci && PUBLISH=1 npm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages ./packages
COPY apps/server ./apps/server
COPY apps/web/package.json ./apps/web/
RUN npm ci --omit=dev --workspace @ai-quotes/server && npm cache clean --force
COPY --from=build /app/apps/web/dist ./apps/web/dist

# Photos, logos and signatures. Mount a volume here and back it up.
RUN mkdir -p /data/files && chown -R node:node /data
ENV FILES_DIR=/data/files HOST=0.0.0.0 PORT=8787
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/server/src/main.ts"]
