# Oko Source — Ready-to-deploy starter

A responsive, multi-platform media-link inspector with a **permission-based direct-media downloader**.

## What works
- Recognizes YouTube, TikTok, Facebook, Instagram, X, Vimeo and other URLs.
- Fetches public oEmbed metadata for YouTube, TikTok and Vimeo where the provider permits it.
- Shows a clear message for platforms that require official credentials/permissions.
- Downloads direct `video/*` or `audio/*` file URLs only, with URL validation, private-network blocking, content-type validation and a configurable size cap.
- Responsive interface, health endpoint, basic security headers and API rate limiting.

## Important limitation
This is not a DRM bypass or a platform-page extractor. It does **not** download media from ordinary YouTube/TikTok/Facebook/Instagram/X post URLs. Use each platform's official download/export functionality or a creator-provided direct file URL when you have permission. YouTube Data API provides metadata, not arbitrary video-file downloads.

## Run locally
Requires Node.js 20+.

```bash
npm install
cp .env.example .env
npm start
```

Open http://localhost:3000

## Deploy
Deploy as a Node.js web service (Render, Railway, Fly.io, VPS, or another Node host):
- Build/install command: `npm install`
- Start command: `npm start`
- Node version: 20+
- Set `MAX_DOWNLOAD_MB` if needed (default 250).
- Set `PORT` if your host requires it.

Do not deploy this behind a static-only host such as GitHub Pages or ordinary Netlify static hosting; the backend is required. If using a reverse proxy, enable HTTPS and request-size/time limits.

## Production checklist
- Replace the sample privacy notice with one matching your actual deployment and logging.
- Add terms of service, abuse contact and copyright/takedown process.
- Configure hosting limits and monitoring.
- Consider malware scanning and stricter approved-host allowlists for public deployments.
- Review platform terms and API requirements before enabling additional official integrations.

## API
- `GET /health`
- `POST /api/inspect` JSON `{ "url": "https://..." }`
- `POST /api/download` JSON `{ "url": "https://..." }`

The download endpoint accepts direct public audio/video file URLs only. It intentionally rejects redirects, private/local addresses, non-media content and files over the configured limit.
