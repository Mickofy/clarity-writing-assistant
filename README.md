# Clarity AI Assistant

A Windows writing assistant that helps you rewrite, understand, and correct text across your apps.

![Clarity dashboard with example activity](docs/images/dashboard-current.png)

*The dashboard shows sample activity and estimated costs.*

## What it does

- **Writing tools:** Rewrite a message, explain difficult text, draft a reply, or check grammar.
- **Floating assistant:** Check writing while working in supported Windows apps, with local-first, local-only, and AI-only options.
- **Activity and review:** Explore request activity, estimated costs, and optional saved corrections.
- **Choose your AI:** Connect Claude, Gemini, an OpenAI-compatible API, or your own Cloudflare Worker in Settings.

![Clarity floating assistant ready to connect](docs/images/floating-assistant-current.png)

## Get started

Clarity targets Windows 10 or 11 on x64. To run from source, install Node.js 22.12 or newer (Node.js 24 recommended), npm, and PowerShell, then run:

```powershell
npm install
npm start
```

Open **Settings → AI Model** to configure a provider. Direct connections do not require your own Cloudflare Worker. For provider settings, an optional Worker, and pricing configuration, see the [community setup guide](docs/COMMUNITY_SETUP.md).

To build a Windows installer, use `npm run build`. For detailed usage, shortcuts, development, and deployment instructions, see the [reference guide](docs/REFERENCE.md).

## Privacy and costs

Clarity can check writing locally. AI-enabled features send text to the configured provider or Worker and may incur charges. Review your settings before using sensitive text. Request text and accepted corrections are optional; see the [reference guide](docs/REFERENCE.md#security-and-privacy) for details.

Never commit API keys, application tokens, or other secrets. Estimated costs depend on reported usage and configured pricing and can differ from your provider bill.

## License

Clarity is an independent community project and is not affiliated with or endorsed by OpenAI. See the [MIT license](LICENSE).
