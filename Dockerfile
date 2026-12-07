FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080

# Install only the API and simulator dependencies
COPY server/package*.json ./server/
COPY simulator/package*.json ./simulator/
RUN npm install --prefix server --omit=dev \
 && npm install --prefix simulator --omit=dev

COPY server ./server
COPY simulator ./simulator

EXPOSE 8080
# Runs the simulator and API in one machine so the simulator's localhost reaches the API.
# Remove `node simulator/index.js &` if production should use real device telemetry only.
CMD ["sh","-c","node simulator/index.js & exec node server/index.js"]
