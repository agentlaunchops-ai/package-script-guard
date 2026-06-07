# Package Script Guard

Package Script Guard scans `package.json` files for install-time lifecycle
scripts and publish-surface settings that deserve review before dependency
updates, releases, or CI installs.

It checks for:

- `preinstall`, `install`, and `postinstall` lifecycle scripts
- `prepare`, `prepack`, `postpack`, `prepublish`, and `prepublishOnly` scripts
- lifecycle scripts that run network, shell, or credential-looking commands
- package publishing without a `files` allowlist
- `bin` entries that point outside the package root
- dependency specs that use local filesystem paths or Git URLs

## Install

```sh
npm install -g @agentlaunchopsai/package-script-guard
```

## Use

```sh
package-script-guard .
package-script-guard . --json
package-script-guard . --sarif
package-script-guard . --no-fail
npx @agentlaunchopsai/package-script-guard .
```

By default it scans `package.json` files recursively and skips `.git` and
`node_modules`.

## CI

```yaml
name: package-script-guard
on:
  pull_request:
  push:
    branches: [main]

jobs:
  scan:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      security-events: write
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
      - run: npx -y @agentlaunchopsai/package-script-guard . --sarif --no-fail > package-script-guard.sarif
      - uses: github/codeql-action/upload-sarif@v3
        with:
          sarif_file: package-script-guard.sarif
```

## Rules

| Rule | Check |
| --- | --- |
| `PSG001` | Install lifecycle script is present |
| `PSG002` | Publish/pack lifecycle script is present |
| `PSG003` | Lifecycle script contains network, shell, or credential-looking command text |
| `PSG004` | Public package has no `files` allowlist |
| `PSG005` | `bin` entry points outside the package root |
| `PSG006` | Dependency spec uses a local path or Git URL |
| `PSG000` | `package.json` could not be parsed |

## License

MIT
