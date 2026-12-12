FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node *.js ./
USER node
ARG APP_VERSION=dev
ENV NODE_ENV=production APP_VERSION=$APP_VERSION
EXPOSE 3000
CMD ["node", "server.js"]
