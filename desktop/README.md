# Comega Desktop

Electron shell for the deployed Comega web app. Web UI deployments appear automatically without rebuilding the desktop installer.

## Commands

```powershell
cd desktop
npm start
npm run build
$env:GH_TOKEN="<GitHub token with release access>"
npm run release
```

Increment `version` in `package.json` before each release. Keep `GH_TOKEN` out of source control.

## Values still to fill in

- Production Comega HTTPS URL.
- Supabase project URL.
- Supabase project: `https://rvivoqjvcymtaqzjpqor.supabase.co`.
- GitHub Releases: `akshitkaushal321/comega-webapp`.
- `build/icon.ico` (256×256 multi-size Windows ICO recommended).

Google may reject OAuth inside Electron (`disallowed_useragent`). If using Google login, switch that flow to the system browser and return with a registered custom protocol callback.

Code signing is not configured; Windows SmartScreen warnings are expected.
