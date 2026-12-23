FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
COPY package.json ./
COPY src ./src
COPY vendor ./vendor
EXPOSE 3000
CMD ["node", "src/server.mjs"]
