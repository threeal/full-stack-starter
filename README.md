# Full-Stack Starter

A minimal template for building a full-stack app in [Rust](https://www.rust-lang.org/) with a [React](https://react.dev/) web frontend, built into a single executable that serves the pages and keeps them in sync with the server over a WebSocket, set up so that formatting, linting, tests, and releases take care of themselves.

## What You Get

- **On every commit** — a pre-commit hook type-checks the Rust and TypeScript code, fixes what [Clippy](https://doc.rust-lang.org/clippy/), rustfmt, [Oxlint](https://oxc.rs/docs/guide/usage/linter), [Oxfmt](https://oxc.rs/docs/guide/usage/formatter), and [dprint](https://dprint.dev/) can fix in place, and stops the commit when something is left for you to fix.
- **On every pull request and push to `main`** — the Check workflow runs the same hook across all files, runs the Rust tests with 100% coverage required, and runs the web tests in a headless browser with 100% coverage required.
- **On every tag you push** — the Release workflow checks that the tag matches the version in `Cargo.toml`, creates a draft GitHub release, then builds a statically linked binary for x86_64 Linux and attaches it to the draft.
- **Every day** — [Dependabot](https://docs.github.com/en/code-security/dependabot) opens pull requests to update Cargo and npm dependencies, GitHub Actions, and the Rust toolchain.

## Starting a Project

1. Create a new repository from this template on GitHub using [this link](https://github.com/new?template_name=full-stack-starter&template_owner=threeal), then clone it.

2. Install [rustup](https://rustup.rs/), [pnpm](https://pnpm.io/), [Lefthook](https://lefthook.dev/), [dprint](https://dprint.dev/), and [cargo-tarpaulin](https://github.com/xd009642/tarpaulin), then install the toolchain pinned in `rust-toolchain.toml`, the web dependencies, and the pre-commit hook:

   ```sh
   rustup install
   pnpm --dir web install
   lefthook install
   ```

3. Make the template yours:

   - **`Cargo.toml`** — Rename the package, and set the version your project starts from.
   - **`src/`** — Replace the placeholder counter in `counter.rs` and its route in `lib.rs` with your own calls and synced values. `live/` carries them between the server and its pages.
   - **`web/index.html`** — Update the page title, icon, and other metadata.
   - **`web/src/`** — Replace the placeholder pages, components, and tests with your own code. `live/` is the pages' side of the sync.
   - **`README.md`** — Replace with a description of your project.
   - **`LICENSE`** — Replace with your preferred license, or keep the [Unlicense](https://unlicense.org/).

   If your server runs on a platform other than x86_64 Linux, change `TARGET` in `.github/workflows/release.yaml` to its target.

4. Commit and push. The hook and the Check workflow both run for the first time, and should pass before you start writing your own code.

## Developing

Run Cargo from the repository root and pnpm from `web/`.

Build and run the app, then open <http://127.0.0.1:3000>:

```sh
cargo run
```

The build embeds the web frontend in the binary, so there's no separate dev server: after changing the code on either side, run `cargo run` again. The build script rebuilds the frontend only when a path listed in `WEB_INPUTS` in `build.rs` changes, so when the frontend build starts reading a new file, such as another config file, add it there, or the app keeps serving the old frontend.

Run the Rust tests with coverage:

```sh
cargo tarpaulin
```

Every file needs 100% coverage, except those you choose to exclude under `exclude-files` in `tarpaulin.toml`.

Run the web tests with coverage, from `web/`:

```sh
pnpm vitest run
```

Every file the tests import needs 100% coverage.

When the pre-commit hook fixes files, it stops the commit so you can review the fixes. Re-stage the changed files and commit again.

## Deploying

The binary contains the whole app, so deploying it means copying it to the server and running it. It listens on the address given by the `HOST` and `PORT` environment variables, defaulting to `127.0.0.1` and `3000`, so set `HOST=0.0.0.0` to accept connections from other machines:

```sh
HOST=0.0.0.0 PORT=8080 ./counter
```

It exits as soon as it receives SIGTERM or SIGINT, without waiting for open connections, and the pages reconnect once it's back.

The WebSocket refuses connections from pages whose `Origin` doesn't match the request's `Host`, so that other websites can't connect on a user's behalf. Behind a reverse proxy, forward the original `Host` header along with the WebSocket upgrade, or every page fails to connect. With [nginx](https://nginx.org/):

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```

The server pings each page every 20 seconds, so a proxy's idle timeout doesn't cut the connection as long as it's longer than that.

Open pages reload themselves when they connect to a server running a different version, so users don't keep using an outdated frontend. This only happens when the version in `Cargo.toml` changes, so a deploy without a new version leaves open pages as they are.

## Releasing

1. Update the version in `Cargo.toml` and merge it to `main`.
2. Push a tag for that version, such as `v1.2.3` or `1.2.3`. The Release workflow creates a draft release with notes generated by GitHub, and attaches the binary once it's built.
3. Review the draft, edit the notes if needed, and publish it.
