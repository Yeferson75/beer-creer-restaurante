FROM node:22-alpine
WORKDIR /app/services/menu-ai-service
COPY services/common /app/services/common
COPY services/menu-ai-service/package*.json ./
RUN npm install --omit=dev
COPY services/menu-ai-service/src ./src
EXPOSE 4001
CMD ["npm", "run", "start"]
