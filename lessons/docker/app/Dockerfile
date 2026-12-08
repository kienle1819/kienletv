FROM node:22-alpine
WORKDIR /app
COPY --chown=node:node . .
USER node
ENV NODE_ENV=production
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -q --spider http://127.0.0.1:3000/ || exit 1
CMD ["node", "server.js"]
