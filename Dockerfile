FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY fixtures ./fixtures
ENTRYPOINT ["node", "src/cli.ts"]
CMD ["demo"]
