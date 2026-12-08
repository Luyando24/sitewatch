FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080

# Install only the API dependencies. The device simulator is a local development
# tool and deliberately never runs on Fly: background readings would both create
# fake alerts and keep consuming database quota.
COPY server/package*.json ./server/
RUN npm install --prefix server --omit=dev

COPY server ./server
COPY shared ./shared

EXPOSE 8080
CMD ["node","server/index.js"]
