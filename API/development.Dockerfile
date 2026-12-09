ARG NODE_VERSION=26-alpine
ARG API_PORT=3000
FROM node:${NODE_VERSION} as development

ENV API_PORT=${API_PORT}

WORKDIR /usr/src/app

COPY package*.json ./

# `npm ci` y no `npm install`: instala exactamente las versiones de
# package-lock.json y falla si el lockfile no coincide con package.json, igual
# que el CI. `npm install` podía resolver otras versiones dentro de los rangos.
RUN npm ci

COPY . .

EXPOSE ${API_PORT}

CMD ["npm", "run", "dev"]
