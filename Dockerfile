# Image for running the API on AWS Lambda. The Lambda Web Adapter passes each
# request to the normal Express server, so the app runs as it does elsewhere.

FROM public.ecr.aws/docker/library/node:24-slim AS build
WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml prisma.config.ts ./
COPY prisma ./prisma

# prisma.config.ts needs DATABASE_URL to be set, but generating the client
# never connects, so a placeholder is enough here.
RUN DATABASE_URL=postgresql://build@localhost/build pnpm install --frozen-lockfile \
 && pnpm prune --prod --ignore-scripts

COPY src ./src

FROM public.ecr.aws/docker/library/node:24-slim
COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:1.0.0 /lambda-adapter /opt/extensions/lambda-adapter

WORKDIR /app
COPY --from=build /app ./

ENV NODE_ENV=production \
    PORT=8080 \
    AWS_LWA_PORT=8080 \
    AWS_LWA_READINESS_CHECK_PATH=/

CMD ["node", "src/server.js"]
