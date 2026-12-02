# Fork notes (tastyseekin/playmate)

This fork follows `whatmekota/playmate` and adds its own work. Branches:

- `main`: a mirror of upstream. Only ever fast-forwarded (`git fetch upstream && git merge --ff-only upstream/main`).
- `develop`: the product. Upstream plus the fork's features (the extra axes, the language fix). The plugin zip is built from here.
- `feat/*`, `fix/*`: one branch per upstream pull request, cut from `main`. Never from `develop`.

## Taking an upstream release

    git fetch upstream
    git switch main && git merge --ff-only upstream/main
    git switch develop && git merge main     # rerere remembers earlier conflict fixes
    node --import tsx --test ...             # the "test" script in package.json
    node build.mjs

`git config rerere.enabled true` is set in this clone. Do it again in a fresh clone.

## Building

Never create a `.env` here: `build.mjs` bakes it into the plugin. Use `node build.mjs` for a local build and load `dist/` in playhound
("Load from folder"). The axes need a playhound with plugin API 10 (see README).
