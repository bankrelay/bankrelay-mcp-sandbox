FROM node:22-alpine

WORKDIR /app

COPY package.json server.json LICENSE README.md ./
COPY src ./src

USER node

ENTRYPOINT ["node", "src/server.mjs"]
