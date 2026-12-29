# Independent community setup on Windows

Install a Windows build from a trusted main-branch run of [Community CI](../.github/workflows/community-ci.yml) or run the desktop app from source with Node.js 22.12 or newer, `npm ci` and `npm start`. Use a model or backend you have access to.

## Connect a model in Clarity

1. Open **Settings → AI Model**.
2. Choose Anthropic Claude, Google Gemini, or OpenAI-compatible API. For compatible APIs, enter the base URL or full `/chat/completions` URL. For example, enter `https://api.openai.com/v1` for OpenAI or `http://localhost:11434/v1` for a running local Ollama server. Remote endpoints require HTTPS. [Claude Messages API](https://platform.claude.com/docs/en/build-with-claude/working-with-messages) · [Gemini compatibility API](https://ai.google.dev/gemini-api/docs/openai) · [Ollama compatibility guide](https://docs.ollama.com/api/openai-compatibility)
3. Enter the exact model name or ID from your provider. For Ollama, use the name of an installed model.
4. Enter the provider's API key. Clarity encrypts it on Windows. For a compatible server that accepts unauthenticated requests, leave the field empty.
5. Select **Save connection**, then try **Express Clearly** with a short sample. Clarity sends AI requests to the saved server. Your provider may charge for those requests.

For estimated costs, enter the current input and output prices in USD per million tokens in the same settings. Both prices are optional and must be supplied together. Use zero for a free rate. The provider must return token usage for the request. Prices apply to new requests, and estimates may differ from invoices because caching, tiered rates, taxes and other charges are not included. If some requests lack usage or pricing data, the dashboard labels the total as partial.

For your own service, accept `POST` at `/chat/completions` under your base URL. Clarity sends `model` and `messages` and expects non-streamed text in `choices[0].message.content`. Understand This asks the model for a JSON explanation. For a `401` or `403`, check the saved key and the model's access permissions. For a missing endpoint or model, check the URL and model name. Enter the final URL if your provider's endpoint redirects.

Leave the API key field blank to keep the saved key for the same provider and URL. Changing the URL requires re-entering a key if the new server needs one. **Remove connection** clears the saved model and key and restores environment settings if present.

Use an endpoint you trust with your writing and key. Clarity stores the URL and model name as readable settings. Keep secrets out of both fields. A direct connection sends the writing and relevant context to that provider. The Worker option sends them to the configured Worker, which forwards them to its AI provider. Under **Grammar checking**, **Local only** prevents new AI requests from the floating bar and **AI only** sends eligible grammar checks to your configured service. Writing Tools have separate controls.

## Use your own Cloudflare Worker

You need a Cloudflare account with access to deploy Workers, an OpenAI API key, and an app authentication token you generate for this Worker.

### 1. Set up a separate Worker

From `cloudflare/mickofy-writing-assistant`, run:

```powershell
npm ci
npx wrangler login
```

Before deploying, change `name` in your local `wrangler.jsonc` to a **unique Worker name** you control, e.g. `yourname-clarity-worker`. Deploy only to your own Cloudflare account; don't connect CI to the author's Cloudflare deployment. The repo's `wrangler.jsonc` is a sample with an existing project name, not credentials.

Set the backend secrets for **your Worker**:

```powershell
npx wrangler secret put OPENAI_API_KEY
npx wrangler secret put WRITING_APP_TOKEN
```

Enter your own OpenAI API key when prompted for `OPENAI_API_KEY`. For `WRITING_APP_TOKEN`, use a unique high-entropy random token (not your API key); keep its value for your desktop configuration. Wrangler's prompts accept secret values without putting them on the command line or in Git history.

Deploy your Worker and note its `https://...` URL:

```powershell
npm run deploy
```

The configured Worker name is separate per Cloudflare account. Review deployment and billing implications before using your own API key. For local Worker development, `.dev.vars.example` illustrates the required bindings. Never commit a populated `.dev.vars` file.

### 2. Configure the desktop app for the Worker

Open **Settings → AI Model**, choose **Cloudflare Worker**, and enter your Worker's URL and its `WRITING_APP_TOKEN`. Save the connection to use it. Clarity encrypts the token on Windows. Saving a different provider replaces the saved connection. Removing the saved connection returns to environment settings, if configured.

Clarity reads the Worker connection settings from process environment variables. Copying the example to `.env` does not configure the app. Keep the Worker's `OPENAI_API_KEY` in Cloudflare secrets.

For a source checkout, you can also use PowerShell. Install dependencies before entering the token. The prompt keeps the token out of command history.

```powershell
npm ci
$env:WRITING_API_URL = "https://your-worker.your-account.workers.dev"
$previousToken = $env:WRITING_APP_TOKEN
try {
  $env:WRITING_APP_TOKEN = [System.Net.NetworkCredential]::new("", (Read-Host "Worker application token" -AsSecureString)).Password
  npm start
} finally {
  $env:WRITING_APP_TOKEN = $previousToken
  Remove-Variable previousToken
}
```

Use the exact deployed URL from Wrangler. The token must match the Worker secret. These commands only set values for the current PowerShell process and its child processes.

For an installed Windows app, prefer **Settings → AI Model**. Use only the Worker application token here. Keep Cloudflare account management tokens separate. Other software running under your Windows account may be able to access your secrets. Rotate exposed tokens and keep credentials out of Git and installers.

The Worker performs authenticated AI requests using its own secrets. The desktop app does not require the provider API key.

To enable estimated costs, open your Worker in the Cloudflare dashboard and go to **Settings → Variables and Secrets**. Add the following plain text variables, then select **Deploy**.

| Variable | GPT-6 Luna value |
| --- | --- |
| `INPUT_USD_PER_MILLION` | `0.10` |
| `OUTPUT_USD_PER_MILLION` | `0.50` |

These values are USD per million tokens for standard GPT-6 Luna requests. Check your provider's current rates and update the values when you change models or prices. Worker users receive estimates from the Worker and do not need to configure these rates in Clarity. Actual charges can differ because the estimate does not include cache discounts or other pricing adjustments. Keep `OPENAI_API_KEY` and `WRITING_APP_TOKEN` as secrets.

### 3. Checks and troubleshooting

- If Clarity says `WRITING_API_URL is not configured`, the app process did not receive that setting.
- If Clarity says `WRITING_APP_TOKEN is not configured`, ensure the app process inherited the token.
- A 401/403 response typically means your desktop token does not match your Worker token; verify both privately.
- Confirm any errors using your own Cloudflare logs. Do not paste secrets, full customer text, or private conversation content into GitHub issues.
- Keep provider keys backend-side, configure appropriate Cloudflare account access controls and billing alerts, and avoid connecting public demos to a live unrestricted API account.
- Running source tests does not exercise your actual OpenAI API or Cloudflare deployment.

## Build your own installer

In the repository root on Windows:

```powershell
npm ci
npm run build
```

The output under `dist/` is an unsigned NSIS installer. GitHub CI also uploads an installer artifact (no automatic deployment). Builds do not embed your application token or OpenAI API key.

## Security notes

The Worker uses a shared application token. Anyone who obtains it may be able to make requests billed to your account. Use separate user authentication and rate limits before offering a public service. The supplied configuration disables invocation logs and traces while keeping error events for troubleshooting.

Request text and correction history are opt-in and encrypted on Windows. Turning either option off stops new saves. Use **Clear log** and **Clear history** to remove existing entries. Activity counts, settings and dictionary words are readable in the local app profile. Keep that folder private.

The committed Worker config preserves its original example name to avoid changing an existing developer's deployment. Set your unique Worker name in a **local uncommitted config** when adapting the project.
