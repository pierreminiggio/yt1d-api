# AGENTS.md

Development and delivery guidelines for this project. Follow them for every change.

## Development: TDD

We use TDD to develop features and fix bugs:

1. Write a failing test first (red).
2. Write the minimum code that makes it pass (green).
3. Refactor while keeping the tests green.

Never write production code without a failing test that justifies it. Keep browser-dependent
code thin and move decision logic into pure functions that can be unit tested (see `src/FormatPicker.ts`).

Run the tests with:

```
npm run test:unit
```

Tests live in `tests/` and are compiled to `.test-build/` (git-ignored).

`dist/` is committed and executed directly by the GitHub workflow (`node dist/cli.js`),
so run `npx tsc -d` and include the updated `dist/` files in every delivery that touches `src/`.

## Delivery: small increments as a zip

Deliveries are made by providing small increments:

- A zip file containing **all the created and edited files**, even if there is only one file,
  each sitting at its correct path relative to the project root.
- The zip contains only created/edited files, never the whole project, `node_modules` or build caches.
- In the chat, print the list of `rm` commands needed to delete the files or folders that must be
  removed to deliver the feature (if any). If nothing has to be deleted, say so explicitly.

Example:

```
rm src/OldFile.ts
rm -r old-folder
```

Keep each increment small and focused on a single feature or fix.
