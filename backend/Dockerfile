FROM node:22-alpine AS build
WORKDIR /app
COPY backend/package*.json ./backend/
RUN npm ci --prefix backend --ignore-scripts
COPY backend ./backend
RUN npm run build --prefix backend

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/backend/package*.json ./backend/
COPY --from=build /app/backend/node_modules ./backend/node_modules
COPY --from=build /app/backend/dist ./backend/dist
COPY --from=build /app/backend/migrations ./backend/migrations
COPY web-legal ./web-legal
EXPOSE 8080
CMD ["node", "backend/dist/index.js"]
