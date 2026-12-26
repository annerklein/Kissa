# Web Dockerfile - Multi-stage build for Kissa Web App
# Supports both ARM (Raspberry Pi) and x86 architectures

# ============================================
# Base stage
# ============================================
FROM node:22-alpine AS base
RUN corepack enable pnpm

WORKDIR /app

# ============================================
# Development stage
# ============================================
FROM base AS development
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY apps/web/package.json ./apps/web/
COPY packages/shared/package.json ./packages/shared/
COPY packages/api-client/package.json ./packages/api-client/
RUN pnpm install --frozen-lockfile || pnpm install

COPY . .
WORKDIR /app/apps/web
CMD ["pnpm", "dev"]

# ============================================
# Builder stage
# ============================================
FROM base AS builder
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY apps/web/package.json ./apps/web/
COPY packages/shared/package.json ./packages/shared/
COPY packages/api-client/package.json ./packages/api-client/
RUN pnpm install --frozen-lockfile || pnpm install

COPY . .

# Build packages first
WORKDIR /app/packages/shared
RUN pnpm build

WORKDIR /app/packages/api-client
RUN pnpm build

# Build web app
WORKDIR /app/apps/web
RUN pnpm build

# ============================================
# Production stage
# ============================================
FROM node:22-alpine AS production
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=builder /app/apps/web/.next/standalone ./
COPY --from=builder /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder /app/apps/web/public ./apps/web/public
CMD ["node", "apps/web/server.js"]
EXPOSE 3000
