# Clarity AI Assistant

> **Unofficial community project.** Not affiliated with or endorsed by OpenAI. The Windows desktop app can be configured with your own backend and credentials; its default Cloudflare deployment name is a project example, not access to the author's account.

**A Windows desktop AI writing assistant for clearer everyday and professional communication.**

Clarity is a personal portfolio project built with **Electron, JavaScript, Cloudflare Workers, and the OpenAI API**. It works directly with selected text in Windows applications so users can rewrite, understand, correct, or reply to text without constantly moving content between apps.

**Current version:** `2.0.0`

**For community users:** Open **Settings → AI Model** to connect Claude, Gemini, or an OpenAI-compatible model. The [Independent setup guide](docs/COMMUNITY_SETUP.md) covers model connections and how to deploy your own Cloudflare Worker.

---

## Preview

![Clarity dashboard](docs/images/clarity-dashboard.png)

Dashboard shows local request attempts, live checks, accepted corrections and estimated cost over 7 or 30 days. The preview uses sample data. Counts start with this version and include failed requests. The longer pause waits three seconds. Finished sentences only waits for terminal punctuation or a new line. Both controls affect live checks in Clarity and the floating bar.

Cost estimates use token usage reported by the provider. For direct models, enter the provider's current input and output USD prices per million tokens in Settings. For a Worker, configure INPUT_USD_PER_MILLION and OUTPUT_USD_PER_MILLION. Estimates apply standard input and output rates without cache discounts or other pricing adjustments, so they may differ from your bill. If only some requests have pricing data, the dashboard shows a partial estimate. An em dash means none of the requests in the selected period have pricing data.

Open Settings to control the floating assistant, change connection defaults and customize shortcuts. Auto-switch and Tab defaults apply to new connections.

Open **Writing Tools** for Write, Selected, Clipboard, and the four writing modes. **Ctrl + Alt + Q** still captures input and opens Writing Tools directly. **Esc** returns from the tool list to Dashboard and hides the window from Dashboard.

![Writing Tools](docs/images/clarity-writing-tools.png)

---

## What Clarity Can Do

### Express Clearly

Turn rough thoughts, incomplete sentences, Taglish, or unclear English into a cleaner and more natural message while preserving the intended meaning.

![Clarity Express Clearly](docs/images/clarity-express.png)

### Understand This

Break down difficult client messages, technical wording, or unfamiliar terms into a simpler explanation.

![Clarity Understand This](docs/images/clarity-understand.png)

### Client Reply

Select or paste a client message and choose **Client Reply** (Alt + 3), or press **Ctrl + Alt + R** on selected text. **Help Me Reply** in Understand This works the same way. Clarity sends only the current message to the AI writing service and drafts one reply in English. Review it alongside the original, edit it, and choose **Copy Reply**. Clarity never sends the reply to the client or includes earlier drafts in the next request.

![Client Reply with a sample message and editable draft](docs/images/clarity-client-reply.png)

### AI request log

Open **Dashboard → AI request log** to see the last 50 request attempts across the floating assistant and Writing Tools. The log starts with this update. Each row includes the request time, source, outcome and reason. The reason filter lists the most frequent triggers first. **Unchanged only** finds grammar checks where the returned wording matched the input after trimming surrounding whitespace. These examples can help identify opportunities for local checks.

Enable **Save request text** in the log to include future inputs. A live check can contain the entire current paragraph. A writing tool can include the entire selection or draft. Text is encrypted on this PC and is off by default, independent of Correction Review. The log does not store AI responses. Clearing the log removes text and reasons while keeping aggregate usage counts and saved corrections. Viewing the log makes no AI requests.

![AI request log with sample data](docs/images/clarity-request-log.png)

### Correction Review

Open **Dashboard → Correction Review** for highlighted changes and learning insights. Local rules count each pattern once per saved correction, rank recurring patterns and show examples from your edits. They cover common changes to verb agreement, capitals, apostrophes, articles and sentence endings. They can miss complex rewrites. Insights use no AI requests and are recomputed from saved corrections.

![Learning insights with sample corrections](docs/images/clarity-review.png)

**Learn from accepted AI corrections** is on by default. Accepting or copying an AI grammar fix can enable a built-in rule for simple pronoun-led sentences. Clarity recognizes past tense with a finished time, base verbs after auxiliaries, continuous tense and present-tense agreement. For example, accepting “She went to school yesterday” for “She go to school yesterday” lets Clarity suggest “They sent the invoice last week” for “They send the invoice last week.” Other unresolved issues can still trigger an AI check.

Learning stores only rule IDs and counts on this computer. It works with correction history off. Turn learning off to pause both learning and reuse, or confirm **Forget patterns** to reset the rules.

**Save accepted corrections** is off by default. When enabled, the last 50 accepted live corrections and copied or pasted grammar results are encrypted on this computer. They include the original and corrected text. Turning off saving keeps past entries. Use **Clear history** and confirm to remove them. Daily counts and learned patterns remain.

### Grammar Only

Correct grammar, spelling, punctuation, and minor awkward wording while keeping the original structure and tone as close as possible.

### Live grammar

Choose **Write** and turn on **Live grammar**. The draft stays separate from Selected and Clipboard for the life of the window. Use **Copy draft** before quitting or moving Clarity to another display, which can recreate the window.

- Finish a sentence or pause for 1.5 seconds. Clarity checks the paragraph you edited (up to 2,000 characters) and highlights changes in a preview.
- Press **Ctrl + Enter** to accept or **Esc** to ignore. Keep typing to dismiss an outdated suggestion.
- Checks run locally first (Harper and, when installed, LanguageTool) and escalate to the configured online Grammar Only service only when uncertain or unresolved. Escalating to AI may incur API costs and converts Tagalog and Taglish to English. Leave it off for sensitive material.

### Floating grammar on Windows

Enable **Floating assistant** in **Settings**. The bar appears at startup and stays on top while you work. Drag the Clarity area to move it. Copying, switching apps and taking a break leave the bar open.

![Floating assistant ready to connect](docs/images/clarity-floating-ready.png)

When Clarity finds a suggestion, review it in the expanded bar before applying or copying it.

![Floating assistant showing a sample grammar suggestion](docs/images/clarity-floating-suggestion.png)

The floating assistant checks English on this PC with [Harper](https://writewithharper.com/docs/harperjs/introduction) and, when installed, [LanguageTool](https://dev.languagetool.org/java-api.html). LanguageTool checks Harper’s revised paragraph for additional grammar mistakes. Harper then verifies any new edits. Clarity uses one suggestion and the existing Tab acceptance flow. For lowercase spelling errors of five or more letters with multiple suggestions, Clarity can use a shared first choice if it differs by just one letter edit or adjacent swap. Disagreements, tense clues and longer messages can still trigger AI. With both engines ready, length alone need not trigger AI for up to 40 words. The local rules can miss errors, so review suggestions before accepting.

With LanguageTool ready, Clarity checks the number of the whole noun phrase in phrases such as “these important report”. It normally preserves the noun and changes the determiner. When a nearby verb agrees with the determiner, Clarity can use a matching noun form instead. It checks the revised paragraph again after each round of edits, up to three rounds. If a grammar choice remains unresolved, Clarity can request an AI check. In local-only mode, **Partial edit** or **Check wording** indicates that issues may remain.

For development on Windows x64, run `npm run setup:grammar` once from PowerShell (standard Windows PowerShell 5.1 or PowerShell 7). The setup verifies and extracts LanguageTool 6.6 and Temurin JDK 21 under `.artifacts/local-grammar` and precompiles `ClarityGrammar.java`. These optional downloads are excluded from Git and the installer. For packaged builds, run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/setup-grammar.ps1 -Destination "<Clarity userData directory>/local-grammar"` using the app's Electron userData directory (the one containing settings.json). Restart Clarity after setup.

The floating bar starts one Java helper and communicates over private pipes. No LanguageTool web server or public API is used. Settings shows its status. During startup Harper continues to handle simple messages. Checks headed for AI wait up to ten seconds for the second engine. If the helper is missing or fails, Clarity retains Harper’s decision and the existing AI fallback preference. Reopen the floating bar to retry after a failure. Closing the bar stops the helper.

Choose **Settings → Grammar checking** for the floating bar. Local first uses local checks and requests AI when needed. Local only prevents new AI requests from the bar, including its Write draft. AI only sends eligible grammar checks directly to the configured AI service, which may increase cost and share text with that service. Mode changes do not cancel requests already sent. Writing Tools and the separate in-app Live grammar setting are unchanged. The dashboard counts checks completed without AI separately from AI requests.

- **Write** opens a reply editor in the bar. Choose **Start** once, type a reply and review the suggested edit. **Copy correction** copies the full draft with the current edit applied. Paste it into your chat, then choose **Next reply**. **Ctrl + Enter** copies the correction when one is shown, or your draft otherwise. **Back** keeps the draft in the bar and returns to the previous field connection.
- **Connect** checks text directly in a supported Windows field using your current floating assistant settings (no confirmation prompt). Click in your reply box and press **Ctrl + Alt + G** or click **Connect**. Adjust **Mode**, **Follow clicks**, and **Tab to accept** anytime from the bar’s options drawer or **Settings**.
- **Auto-switch** follows your **Settings** default (`Follow clicks`) and can be toggled in the bar’s options drawer. Click inside safe editable text boxes—including chatboxes, AI prompt boxes (such as Antigravity), comments, email bodies, and native editors—to move live grammar there, keeping your Tab preference. If a button opens a separate editor, click inside the new text area. Clarity checks only the click location and Windows accessibility metadata, blocking passwords, sensitive/auth/payment fields, search bars, browser address bars, and non-editable dropdowns. The current paragraph, including existing draft text, can be sent to AI as soon as you click. Pause before opening sensitive drafts, or use **Switch** for manual control.
- **Tab to accept** follows your **Settings** default and can be toggled in the bar’s options drawer. When **Tab** appears beside **Accept**, press it once to apply the correction without sending the message. While the badge is visible, plain Tab takes priority over focus navigation, indentation and the chat app’s autocomplete. Clear the toggle if you prefer those shortcuts. Modified shortcuts such as Shift + Tab stay available. Windows reserves Tab system-wide while the badge is visible, so a press immediately after switching windows can be intercepted before Clarity detects the change. If Tab is unavailable, use the button.
- **Accept** applies the reviewed correction to the connected draft without using the clipboard. Pause briefly while Clarity rechecks the field and text. **Applied** means Windows returned the corrected text. Check the draft before sending. Replacing text can remove formatting or mentions, so choose **Copy** for formatted drafts.
- **Multiline messages** support Tab one paragraph at a time. Clarity selects the exact reviewed text, checks the position and focus again, and types only the replacement. It leaves existing line breaks in place and never presses Enter or Send. If Windows cannot verify the selection, use **Copy correction**. Fields that expose only a paragraph for reading also use Copy.
- **WhatsApp Desktop and Messenger in Chrome** use this selection method even for single-line drafts. Clarity checks the page’s hostname locally to recognize Facebook and Messenger message fields. Other single-line fields use the Windows control’s plain-text replacement method.
- **Pause** stops new checks in the current mode. **Resume** checks the current text again. The customizable shortcut also toggles pause once connected or while writing in the bar. Already submitted requests may finish but their suggestions are discarded. **×** closes the bar and discards the draft. The shortcut reopens it. Disable the setting to keep it off at startup.

Both modes send one paragraph at a time to the configured online Grammar Only service. Avoid private information. Write accepts up to 2,000 characters. Windows UI Automation reads a standard text box locally (up to 2,000 characters) or just the editable paragraph at the cursor in supported rich-text editors. Reported password fields and some sensitive labels are blocked. Apps can mislabel fields or expose no editable text. **Write** works independently of field support.

### Replace Selection

After reviewing a result, Clarity can return the approved text directly to the selected editable text in the source application.

Clarity temporarily hides to let Windows paste into the source app, then shows the existing result again without taking keyboard focus from the source. Copy also leaves the result open.

Replace Selection is intended for editable controls such as:

- textareas and text inputs;
- Facebook/browser composers;
- Notepad;
- VS Code and other editors.

It cannot modify static webpage content, already-sent messages, or other read-only text.

---

## Tech Stack

| Area                 | Technology                                |
| -------------------- | ----------------------------------------- |
| Desktop application  | Electron                                  |
| Application language | JavaScript                                |
| UI                   | HTML, CSS, JavaScript                     |
| AI backend           | Direct connection or Cloudflare Worker    |
| AI service           | Claude, Gemini, OpenAI-compatible API, or the Worker's OpenAI API |
| Release workflow     | Locally built and manually distributed     |
| Windows integration  | PowerShell + Win32 APIs                   |
| Packaging            | Electron Builder + NSIS                   |
| Version control      | Git + GitHub                              |

---

## Global Shortcuts

Clarity uses a compact `Ctrl + Alt` shortcut cluster.

| Shortcut         | Action             |
| ---------------- | ------------------ |
| `Ctrl + Alt + Q` | Open Writing Tools |
| `Ctrl + Alt + W` | Quick Express      |
| `Ctrl + Alt + E` | Quick Understand   |
| `Ctrl + Alt + R` | Client Reply |
| `Ctrl + Alt + T` | Quick Grammar      |
| `Ctrl + Alt + G` | Floating Grammar (opt-in) |

The shortcuts are editable from Clarity's **Shortcuts & Settings** panel.

### Modifier-hold workflow

Clarity supports keeping `Ctrl + Alt` held while tapping action keys:

```text
Hold Ctrl + Alt

W → Express
E → Understand
R → Client Reply
T → Grammar
Q → Open Writing Tools
```

The selected-text capture system safely handles the held modifiers instead of requiring the user to release the full shortcut chord immediately.

---

## Selected-Text Capture

On Windows, Clarity uses a persistent PowerShell helper to capture selected text efficiently.

The capture flow is designed to:

- preserve the user's clipboard;
- wait only for the shortcut action key when modifiers remain held;
- safely neutralize held modifiers during the internal copy operation;
- restore modifier state afterward;
- remember the last valid external source window;
- fall back to a one-shot capture path if the persistent helper is unavailable.

Clarity does **not** continuously record keystrokes.

---

## Multi-Monitor Behavior

Clarity positions itself on the display where the shortcut is invoked.

For reliability:

- same-monitor openings reuse the existing Electron window;
- cross-monitor openings recreate the BrowserWindow when needed;
- the renderer uses a frame-ready handshake to avoid stale content and visual flashes.

The small additional delay during a cross-monitor switch is intentional.

---

## Architecture

```
Source application
      | Selected text
      v
Clarity AI Assistant (Electron main process)
      ├─ Custom model → Claude, Gemini, or an OpenAI-compatible endpoint
      └─ Worker configuration → Your Cloudflare Worker → OpenAI API
```

Clarity stores the custom model's API key using Windows-protected encryption. If you use the Worker, its OpenAI key is stored in Cloudflare secrets.

### Worker deployment

The Cloudflare Worker source and Wrangler configuration are in `cloudflare/mickofy-writing-assistant/`. To enable automatic deployments, create your own Worker, configure its name locally, and connect it to your GitHub repository in Cloudflare Workers Builds with:

- Production branch: `main`
- Root directory: `cloudflare/mickofy-writing-assistant`
- Deploy command: `npm run deploy`
- Build command: leave empty
- Build watch paths: `cloudflare/mickofy-writing-assistant/**` and `src/main/writing-prompt.cjs`
- Preview builds: disabled

After the one-time connection, changes merged to `main` will deploy from this folder. The Wrangler configuration includes an example Worker name. Set a name appropriate for your account before deploying. Its deploy command uses `--keep-vars`, preserving runtime variables configured in Cloudflare; Worker secrets remain Cloudflare-side.

---

## Project Structure

```
clarity-ai-assistant/
├─ build/
│  └─ icon.ico
├─ docs/
│  ├─ COMMUNITY_SETUP.md
│  └─ images/
├─ scripts/
│  └─ setup-grammar.ps1
├─ src/
│  ├─ main/
│  │  ├─ api-client.js
│  │  ├─ clipboard.js
│  │  ├─ settings.js
│  │  ├─ win-helpers.js
│  │  └─ window-security.js
│  ├─ renderer/
│  │  ├─ activity.js
│  │  ├─ field.css
│  │  ├─ field.html
│  │  ├─ field.js
│  │  ├─ grammar-preview.js
│  │  ├─ index.html
│  │  ├─ local-writing.js
│  │  ├─ renderer.js
│  │  ├─ settings-panel.js
│  │  └─ styles.css
│  ├─ ClarityGrammar.java
│  ├─ dictionary.js
│  ├─ field-preload.js
│  ├─ field-session.ps1
│  ├─ floating-grammar.js
│  ├─ grammar-worker.js
│  ├─ language-tool.js
│  ├─ learning.js
│  ├─ live-grammar.js
│  ├─ local-checker.js
│  ├─ local-grammar.json
│  ├─ main.js
│  ├─ paste-session.js
│  ├─ preload.js
│  ├─ usage.js
│  ├─ whatsapp-renderer.ps1
│  ├─ win-capture-helper.ps1
│  └─ win-paste-helper.ps1
├─ cloudflare/
│  └─ mickofy-writing-assistant/
│     ├─ worker.js
│     ├─ worker.test.mjs
│     ├─ package.json
│     └─ wrangler.jsonc
├─ tests/
├─ package.json
├─ package-lock.json
├─ .gitignore
└─ README.md
```

The `mickofy-writing-assistant` Worker handles writing and AI requests.

---

## Requirements

Development currently targets:

- Windows 10/11;
- Windows x64;
- Node.js 22.12 or newer (Node.js 24 recommended)
- npm;
- PowerShell;
- internet access for AI requests.

---

## Install Dependencies

```powershell
npm install
```

---

## Desktop Environment Variables for the Worker

Set these environment variables when connecting Clarity to your Cloudflare Worker:

```text
WRITING_API_URL
WRITING_APP_TOKEN
```

The root [`.env.example`](.env.example) documents the two values. **The desktop app currently reads process environment variables; copying the example to `.env` alone does not configure the application.** For a development PowerShell session, set both environment variables before running `npm start`. For an installed Windows app, configure user environment variables and restart the app (or sign out/in to refresh the environment).

For the Worker path, put the OpenAI API key in your Cloudflare Worker secrets. For a direct connection, enter your provider key in **Settings → AI Model**. See the [Independent setup guide](docs/COMMUNITY_SETUP.md).

### Purpose

| Variable            | Purpose                                                        |
| ------------------- | -------------------------------------------------------------- |
| `WRITING_API_URL`   | URL of the writing-assistant Cloudflare Worker                 |
| `WRITING_APP_TOKEN` | Token used by the desktop app to authenticate writing requests |

Do not commit production tokens or secrets to GitHub.

---

## Cloudflare Secrets

Keep secrets in Cloudflare Worker environment bindings/secrets rather than hardcoding them into `worker.js`.

Do not commit values such as:

```text
API keys
application tokens
private credentials
```

Recommended ignored local files include:

```gitignore
.env
.env.*
!.env.example

.dev.vars
.dev.vars.*
```

---

## Run in Development

```powershell
npm start
```

Restart Clarity after making local desktop code changes.

---

## Build Windows Installer

```powershell
npm run build
```

The Windows x64 build is produced with Electron Builder and NSIS.

Expected release artifacts include:

```text
dist/
└─ Clarity AI Assistant Setup 2.0.0.exe
```

`dist/` remains outside source control.

---

## Automated Community Builds

GitHub Actions runs source/Worker tests and generates an **unsigned Windows installer artifact** for pull requests and `main`. Download it from a successful [Community CI workflow](https://github.com/Mickofy/clarity-writing-assistant/actions/workflows/community-ci.yml). These artifacts are temporary CI downloads, not signed stable releases. Use a direct model connection or your own configured Worker for AI features.

## Manual Releases

Build and distribute each desktop release manually:

```powershell
npm version patch --no-git-tag-version

git status
git diff
git add .
git status
git diff --cached
git commit -m "Release 2.0.0"
git push

npm run build
```

Build after committing so the installer corresponds to the source in Git. The Windows x64 installer is written to `dist/`. Share and install that file manually; installed copies do not check for or install updates automatically.

---
## Security and Privacy

Clarity is built around a small Electron security boundary:

- `contextIsolation: true`;
- `nodeIntegration: false`;
- renderer sandbox enabled;
- privileged Electron functionality exposed through the preload bridge;
- Worker requests authenticate with the application token, and direct requests use the configured provider key when required;
- direct model keys are encrypted in the user's app data on Windows, and Worker provider keys are configured in Cloudflare secrets;
- no continuous keystroke logging;
- clipboard contents are restored after internal capture operations when possible;
- results remain reviewable/editable before being copied or returned to the source application.

Never commit `.env`, `.dev.vars`, API keys, tokens, or other credentials.

Before publishing, review the files staged for Git, documentation images, and older commits. Check author and committer addresses as well as file contents. Scan the working tree and history for secrets and enable GitHub push protection where available. A clean scan cannot rule out personal data in screenshots or commit metadata.

---

## Git

Before committing:

```powershell
git status
git diff
```

Stage changes:

```powershell
git add .
```

Review exactly what is staged:

```powershell
git status
git diff --cached
```

Then commit and push:

```powershell
git commit -m "Describe the change"
git push
```

---

## Current v2.0.0 Highlights

Version `2.0.0` includes:

- local-first grammar checking (Harper + optional LanguageTool with precompiled Java bridge);
- floating Windows grammar assistant with Tab-to-accept, auto-switch, personal dictionary, and quick Undo;
- Dashboard activity metrics, AI request log, and encrypted opt-in Correction Review;
- Express Clearly with optional **As AI prompt** and **Develop idea** variants;
- static unpacked Windows capture, paste, and WebView2 helper scripts (no runtime `%TEMP%` script dropping);
- hardened Electron window/session security, strict IPC sender checks, and allowlisted settings persistence;
- hardened Cloudflare Worker with timing-safe auth, bounded request parsing, XML delimiter escaping, and Traces enabled.

---

## Development Notes

The selected-text capture and Replace Selection paths interact directly with Windows focus, clipboard, keyboard, and window state. Changes to those systems should be tested carefully in at least:

```text
Notepad
VS Code
a Chromium browser
Facebook/browser composer
same-monitor usage
cross-monitor usage
```

For shortcut testing, also verify:

```text
Hold Ctrl + Alt
tap W / E / R / T / Q
release Ctrl + Alt
confirm normal keyboard state afterward
```

---

## Author

**Micko**

Clarity AI Assistant is a personal desktop productivity project focused on clearer professional communication and practical Windows-native workflows.

## Community reuse and licensing

Licensed under the [MIT License](LICENSE). Community users can connect a model they have access to or configure their own Cloudflare Worker. Please keep user text, credentials, and private logs out of public issues.

The public repository starts with a fresh history. A live independent installation has not yet been verified.
