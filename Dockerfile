FROM node:22-alpine AS base
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM base
COPY src/ ./src/
USER node
CMD ["node", "src/index.js"]
