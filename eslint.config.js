// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const prettierConfig = require('eslint-config-prettier');

module.exports = defineConfig([
  expoConfig,
  prettierConfig,
  {
    ignores: [
      'dist/*',
      'node_modules/*',
      '.expo/*',
      '.claude/**',
      'dist-*/**',
      'playwright-report/**',
      'test-results/**',
      // has its own package.json and tsconfig; its dependencies are not installed by the root npm ci
      'tools/ai/**',
    ],
  },
]);
