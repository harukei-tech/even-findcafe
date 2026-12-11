# 開発用コンテナ (Vite 開発サーバー / 型チェック / テスト / パッケージ作成)
FROM node:22-bookworm-slim

# node ユーザー (uid 1000) で動かし、作ったファイルが WSL 側で root 所有にならないようにする
RUN mkdir -p /app/node_modules && chown -R node:node /app
USER node
WORKDIR /app

# node_modules は named volume に置く (WSL 側の node_modules と混ざらないように)
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci

EXPOSE 5180
CMD ["npm", "run", "dev"]
