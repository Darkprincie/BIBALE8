# BIBALE8 sync server (SQLite) + web app — one container.
# Works on Render, Railway, Fly.io, Coolify, any Docker host.
# Node 24 provides the built-in node:sqlite database engine.
FROM node:24-alpine
WORKDIR /app
# Install server deps first (nodemailer for password-reset emails)
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev
# App code
COPY server/server.js server/test-api.js ./server/
COPY app/ app/
# SQLite database lives at /data/bibale8.db — mount a persistent disk there
# in production (Render: add a Disk mounted at /data; without it the DB is
# ephemeral and resets on redeploy — fine for trials).
ENV PORT=8787 BIBALE8_DB=/data/bibale8.db
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:8787/api/health || exit 1
CMD ["node", "server/server.js"]
