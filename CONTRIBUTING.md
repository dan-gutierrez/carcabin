# Contributing

Thanks for taking the time to help. Issues and pull requests are welcome.

## Ground rules

- Keep the Swift package and the TypeScript library in step. They are two implementations of the same model, and the shared fixtures are what prove they agree.
- Do not change the acoustics algorithms or their constants without a test that shows why and a fixture update. If you change them, regenerate `fixtures/cabins.json` with `swift run MakeFixtures` and commit the new file.
- Keep the web library free of runtime dependencies.
- Do not add anything that sends audio, files or data to a server.
- Write plain language in comments and docs: no hype, no emoji, no em dashes.

## Making a change

1. Open an issue or describe the change in the pull request.
2. Make the change in `Sources/CarCabin/` and `web/src/`.
3. Add or update tests in `Tests/CarCabinTests/` and `web/test/`.
4. Run the checks:

```sh
swift test
cd web && npm install && npm test && npm run build
```

5. Describe what you changed and what you could not verify in the pull request.

## Where things live

- `Sources/CarCabin/` Swift library: geometry, materials, presets, image-source renderer, compensation EQ, band filters and decay analysis.
- `Sources/MakeFixtures/` Small Swift executable that writes `fixtures/cabins.json`.
- `Tests/CarCabinTests/` Swift tests.
- `web/src/` TypeScript library: `cabin.ts` geometry, `render.ts` renderer and EQ, `analysis.ts` measurements, `player.ts` Web Audio playback, `index.ts` public exports.
- `web/demo/` Vite demo page: `index.html`, `style.css`, `main.ts`.
- `web/test/` Vitest tests, including the fixture comparison.
- `fixtures/cabins.json` Shared impulse responses and octave-band levels.

## Style

- Swift: match the style of the surrounding files. Public API gets short doc comments.
- TypeScript: strict mode, no `any`, extensionless relative imports.
- Tests: each test should say what behaviour it protects. Avoid tests that only restate an implementation detail.

## License

By contributing, you agree your contributions are licensed under the MIT License.
