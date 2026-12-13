// Плоская конфигурация ESLint (Expo). Сервер (server/) проверяется TypeScript отдельно: `npm run typecheck:server`.
const { defineConfig } = require('eslint/config');
const expo = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expo,
  { ignores: ['dist/*', '.expo/*', 'node_modules/*', 'server/**', 'e2e/**'] },
]);
