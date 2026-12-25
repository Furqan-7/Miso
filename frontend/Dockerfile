# Build from the repository root: docker build -f frontend/Dockerfile .
FROM node:22-slim
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY shared/package.json shared/
COPY frontend/package.json frontend/
RUN pnpm install --frozen-lockfile --filter frontend...

COPY shared shared
COPY frontend frontend
# Where /backend/* is proxied to (baked into the build's rewrites)
ARG BACKEND_URL=http://localhost:3001
ENV BACKEND_URL=$BACKEND_URL
# Next.js keeps pages it made again in .next, also when it doesn't run as root
RUN pnpm --filter frontend build && chown -R node:node frontend/.next

ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "frontend/node_modules/next/dist/bin/next", "start", "frontend", "-p", "3000"]
