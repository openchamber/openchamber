import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import pluginReact from "eslint-plugin-react";
import pluginMaintainability from "eslint-plugin-maintainability";
import { defineConfig } from "eslint/config";

export default defineConfig([
  { ignores: ['dist', 'build', 'public', 'static', 'prototype', '.next', '.eslintcache'] },
  { files: ["**/*.{js,mjs,cjs,ts,mts,cts,jsx,tsx}"], plugins: { js, maintainability: pluginMaintainability }, extends: ["js/recommended"], languageOptions: { globals: { ...globals.browser, ...globals.node } } },
  tseslint.configs.recommended,
  pluginReact.configs.flat.recommended,
  { settings: { react: { version: '19' } } },
  { rules: { 'react/react-in-jsx-scope': 'off' } },
  { rules: { '@typescript-eslint/no-explicit-any': 'warn' } },
  {
    rules: {
      // 允许未使用的函数参数（Fastify、React 回调等场景需要保留签名）
      'no-unused-vars': ['error', { 
        args: 'none',  // 不检查函数参数
        vars: 'all',
        varsIgnorePattern: '^_',
        caughtErrors: 'all',
        caughtErrorsIgnorePattern: '^_'
      }],
      '@typescript-eslint/no-unused-vars': ['error', { 
        args: 'none',  // 不检查函数参数
        vars: 'all',
        varsIgnorePattern: '^_',
        caughtErrors: 'all',
        caughtErrorsIgnorePattern: '^_'
      }],
    }
  },
  {
    rules: {
      'max-lines-per-function': ['error', {
        max: 200,
        skipComments: true,
        skipBlankLines: true
      }],
      'max-params': ['error', 5],
      'max-depth': ['error', 5],
      'complexity': ['error', 20],
      'maintainability/cognitive-complexity': ['error', { maxComplexity: 25 }]
    }
  }
]);
