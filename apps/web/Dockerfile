FROM node:22-alpine
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.0.0 --activate
COPY package.json pnpm-workspace.yaml ./
COPY packages ./packages
COPY apps/web ./apps/web
RUN pnpm install
RUN pnpm --filter @dineos/web build
EXPOSE 3000
CMD ["pnpm", "--filter", "@dineos/web", "start"]
