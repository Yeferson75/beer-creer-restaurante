FROM node:22-alpine
WORKDIR /app/services/gateway
COPY services/common /app/services/common
COPY services/gateway/package*.json ./
RUN npm install --omit=dev
COPY services/gateway/src ./src
EXPOSE 4000
CMD ["npm", "run", "start"]
