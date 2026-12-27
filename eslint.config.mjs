import eslintComments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier/flat';
import sonarjs from 'eslint-plugin-sonarjs';
import { defineConfig, globalIgnores } from 'eslint/config';
import noDuplicateTests from './eslint-rules/no-duplicate-tests.mjs';

// Exact-path match: the bare barrel is blocked, date-fns/<fn> subpaths are not.
const dateFnsBarrelRestriction = {
  name: 'date-fns',
  message:
    'Import from a subpath such as date-fns/format to keep test and bundle import cost low.',
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  eslintComments.recommended,
  {
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
      reportUnusedInlineConfigs: 'error',
    },
  },
  {
    plugins: { sonarjs },
    rules: {
      '@eslint-community/eslint-comments/require-description': 'error',
      '@eslint-community/eslint-comments/disable-enable-pair': [
        'error',
        { allowWholeFile: true },
      ],
      'sonarjs/no-commented-code': 'error',
      'sonarjs/no-identical-functions': 'error',
      'sonarjs/no-collection-size-mischeck': 'error',
      'no-console': ['error', { allow: ['warn', 'error'] }],
      'no-inline-comments': [
        'error',
        {
          ignorePattern:
            '^\\s*(?:eslint-|@ts-|prettier-|(?:istanbul|c8|v8) ignore)',
        },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "ThrowStatement > NewExpression[callee.name='Error'] Identifier[name='message']",
          message:
            'Do not throw `new Error(supabaseError.message)` — use throwIfSupabaseError() from @/lib/errors to keep DB detail server-side.',
        },
        {
          selector: "JSXAttribute[name.name='style']",
          message:
            'No inline styles (constitution 3.2). Use Tailwind classes, theme tokens, or SVG attributes (see ProgressBar, ColorSwatch).',
        },
      ],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [dateFnsBarrelRestriction],
          patterns: [
            {
              group: ['@/features/*/*'],
              message:
                'Import from the feature barrel (@/features/<name>), not its internals (constitution 2.6).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['test/**/*.{ts,tsx}'],
    plugins: { local: { rules: { 'no-duplicate-tests': noDuplicateTests } } },
    rules: {
      'local/no-duplicate-tests': 'error',
      'no-restricted-imports': ['error', { paths: [dateFnsBarrelRestriction] }],
    },
  },
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'coverage/**',
    'public/pdfjs/**',
    'public/ocr/**',
    'next-env.d.ts',
    // Harness scripts have a separate permission-protected review surface.
    '.claude/**',
  ]),
]);

export default eslintConfig;
