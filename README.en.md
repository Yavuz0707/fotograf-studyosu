# Fotoğraf Stüdyosu · Photo Studio

[Türkçe README](README.md)

Enhance JPEG, PNG, or WebP photos using your own provider credentials. Compare
the original with the result and download the edited image. The Turkish-language
interface uses vanilla HTML, CSS, and JavaScript, served by Node.js.

## Run locally

Use Node.js 22 or later. There are no npm dependencies.

```sh
node server.mjs
```

Open [Photo Studio](http://127.0.0.1:3000). Choose a model from **Model**, enter
your provider credentials, then choose a photo or drag it into the upload area.
Select **İyileştir** (Enhance) and use **Sonucu indir** (Download result) to save
the provider's image. The info button next to the credentials opens the setup
guide for the selected provider.

Switching providers clears the credential fields. Both Cloudflare models share
the token and Account ID fields. Every model switch masks the key again and
keeps the selected photo and any previous result visible. The result label shows
which model produced it. Each submission makes one generation request.

## Models and credentials

- **Cloudflare · FLUX.2 Klein 9B** is the default and uses the conservative
  restoration prompt. In the Cloudflare dashboard, open **Workers AI → Use REST
  API → Create a Workers AI API Token**. Enter the token and **Account ID** from
  the same page. [Workers AI REST API guide](https://developers.cloudflare.com/workers-ai/get-started/rest-api/).
- **Cloudflare · FLUX.2 Dev — Profesyonel Fotoğraf** uses the same Cloudflare
  credentials and the professional photo prompt. [FLUX.2 Dev docs](https://developers.cloudflare.com/workers-ai/models/flux-2-dev/).
- **Google Gemini · 3.1 Flash Image** uses the same professional photo prompt
  as Dev. In Google AI Studio, select **API Keys → Create API key**, choose a
  project, and enable paid Gemini API billing for that project. It pays for the
  requests made with its key. [API keys](https://aistudio.google.com/apikey),
  [billing](https://ai.google.dev/gemini-api/docs/billing), and
  [pricing](https://ai.google.dev/gemini-api/docs/pricing).

## Image handling and security

- The server accepts one JPEG, PNG, or WebP image up to 8 MiB. It checks the
  file signature against the declared type. Up to two requests run concurrently,
  with a 120-second provider timeout and a 24 MiB provider response limit.
- The browser fits Cloudflare's reference copy within 512 × 512 pixels for
  Klein and keeps both sides below 512 pixels for Dev. Cloudflare requests
  include explicit width and height, between 256 and 1920 pixels per side,
  selected to match the source aspect ratio as closely as possible. The app
  reports when Cloudflare returns different dimensions. Gemini requests
  **1K** output and lets the model choose the aspect ratio from the reference.
  Downloads preserve the provider's original image bytes.
- The browser sends credentials only to the same-origin enhancement endpoint.
  The server forwards them only to the fixed HTTPS endpoint for the selected
  provider. The app does not persist or log API keys or photos. A server
  operator can inspect live requests, so use a server you trust.

## Network access

Local HTTP listens only on `127.0.0.1`. Access over the network requires HTTPS.
Use a valid certificate and a port the Node.js process can bind to.

```sh
APP_ORIGIN=https://demo.example.com PORT=443 BIND_HOST=0.0.0.0 \
TLS_CERT_FILE=/path/to/fullchain.pem TLS_KEY_FILE=/path/to/privkey.pem \
node server.mjs
```
