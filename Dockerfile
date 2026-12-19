FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV HOSTED=1 PORT=3000
EXPOSE 3000
CMD ["node", "server.js"]
