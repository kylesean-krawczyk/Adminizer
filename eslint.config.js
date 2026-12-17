// Code checker settings (ESLint 9), rewritten in CHG-0006.
// Checks the app's own code (src/) and the Netlify functions. Rules that the
// existing code already breaks are set to "warn" so the checker can run
// without blocking work; tighten them to "error" as code gets cleaned up.
import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      '.netlify/**',
      'supabase/**',
      'scripts/**',
      'public/**',
      '**/*.config.{js,ts,cjs,mjs}'
    ]
  },
  {
    files: ['src/**/*.{ts,tsx}', 'netlify/**/*.ts'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.browser, ...globals.node }
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      // Existing code breaks these often; report them, don't block.
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-empty-object-type': 'warn',
      '@typescript-eslint/no-require-imports': 'warn',
      'no-case-declarations': 'warn',
      'no-useless-escape': 'warn',
      'no-empty': 'warn',
      'prefer-const': 'warn',
      // Two real bugs found when the checker first ran (CHG-0006); reported,
      // left for their own change, then set these back to 'error':
      //   src/components/Dashboard.tsx: useEffect runs after an early return
      //   src/utils/schemaValidator.ts: an else-if branch that can never run
      'react-hooks/rules-of-hooks': 'warn',
      'no-dupe-else-if': 'warn'
    }
  }
)
