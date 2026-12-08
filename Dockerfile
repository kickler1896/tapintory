FROM node:22-alpine
WORKDIR /app
COPY package.json server.mjs ./
COPY public ./public
COPY LICENSE ./public/LICENSE.txt
COPY package.json server.mjs Dockerfile LICENSE VERSION /source/
COPY README.md CHANGELOG.md CONTRIBUTING.md SECURITY.md PRIVACY.md CODE_OF_CONDUCT.md RELEASE_CHECKLIST.md /source/
COPY compose.yaml compose.public.yaml compose.spoolmansync.yaml .env.example .env.public.example .dockerignore .gitignore /source/
COPY public /source/public
COPY docs /source/docs
COPY scripts /source/scripts
COPY test /source/test
COPY .github /source/.github
RUN tar -czf /app/public/tapintory-source.tar.gz -C /source . && rm -rf /source
ENV NODE_ENV=production PORT=3100
EXPOSE 3100
CMD ["node", "server.mjs"]
