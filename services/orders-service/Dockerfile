FROM node:22-alpine
WORKDIR /app/services/orders-service
COPY services/common /app/services/common
COPY services/orders-service/package*.json ./
RUN npm install --omit=dev
COPY services/orders-service/src ./src
EXPOSE 4002
CMD ["npm", "run", "start"]
