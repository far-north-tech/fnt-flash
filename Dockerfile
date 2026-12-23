# Dev server with hot reload (target: dev), or the production build served by nginx (target: prod).
# The container only serves the site: the browser on the host talks to the board over WebUSB, so no USB
# passthrough is needed.

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# The cache mount keeps npm's downloads between builds, for when a version bump or new dependency reruns this step.
RUN --mount=type=cache,target=/root/.npm npm ci

FROM deps AS dev
COPY . .
EXPOSE 5173
CMD ["npm", "run", "dev"]

FROM deps AS build
# The image has no .git, so the commit shown in the page footer comes from here (see compose.yaml).
ARG GIT_COMMIT
ENV GIT_COMMIT=${GIT_COMMIT}
COPY . .
RUN npm run build

FROM nginx:1-alpine AS prod
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
