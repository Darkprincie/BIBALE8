# BIBALE8 sync server + web app — one container, zero dependencies.
# Works on Render, Railway, Fly.io, Coolify, any Docker host.
FROM node:22-alpine
WORKDIR /app
COPY server/ server/
COPY app/ app/
# Data lives outside the image layers if you mount a volume at /data
# (set BIBALE8_DATA=/data/data.json there; without a volume it still runs,
# with an ephemeral database — fine for trials, attach a disk for keeps).
ENV PORT=8787 BIBALE8_DATA=/data/data.json
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:8787/api/health || exit 1
CMD ["node", "server/server.js"]
