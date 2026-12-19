import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default [
  { ignores: ['.npm-cache/**', 'coverage/**', 'fixtures/**', 'state/**', 'runs/**', 'reports/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { rules: { '@typescript-eslint/no-explicit-any': 'error', 'no-empty': 'error' } },
];
