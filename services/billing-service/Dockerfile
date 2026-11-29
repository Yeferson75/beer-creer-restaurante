FROM node:22-alpine
WORKDIR /app/services/billing-service
COPY services/common /app/services/common
COPY services/billing-service/package*.json ./
RUN npm install --omit=dev
COPY services/billing-service/src ./src
EXPOSE 4003
CMD ["npm", "run", "start"]
