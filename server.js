import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import dns from "node:dns/promises";
import net from "node:net";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3000);
const MAX_BYTES = Math.max(1, Number(process.env.MAX_DOWNLOAD_MB || 250)) * 1024 * 1024;

app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: {
  directives: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
    imgSrc: ["'self'", "data:", "https:"],
    connectSrc: ["'self'"],
    mediaSrc: ["'self'", "blob:", "https:"],
    objectSrc: ["'none'"], frameAncestors: ["'none'"]
  }
}}));
app.use(express.json({ limit: "20kb" }));
app.use("/api", rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false }));
app.use(express.static(path.join(__dirname, "public")));

const platforms = [
  { id:"youtube", name:"YouTube", hosts:["youtube.com","www.youtube.com","youtu.be","m.youtube.com"] },
  { id:"tiktok", name:"TikTok", hosts:["tiktok.com","www.tiktok.com","vm.tiktok.com","vt.tiktok.com"] },
  { id:"facebook", name:"Facebook", hosts:["facebook.com","www.facebook.com","m.facebook.com","fb.watch"] },
  { id:"instagram", name:"Instagram", hosts:["instagram.com","www.instagram.com"] },
  { id:"x", name:"X", hosts:["x.com","www.x.com","twitter.com","www.twitter.com"] },
  { id:"vimeo", name:"Vimeo", hosts:["vimeo.com","www.vimeo.com","player.vimeo.com"] }
];

function parseHttpUrl(input) {
  let u;
  try { u = new URL(input); } catch { throw new Error("Please enter a valid URL."); }
  if (!["http:", "https:"].includes(u.protocol)) throw new Error("Only HTTP and HTTPS links are accepted.");
  if (u.username || u.password) throw new Error("URLs containing credentials are not accepted.");
  return u;
}
function detectPlatform(host) {
  const h = host.toLowerCase().replace(/\.$/, "");
  return platforms.find(p => p.hosts.some(x => h === x || h.endsWith("." + x))) || null;
}
function safeTitle(s) {
  return String(s || "Media link").replace(/[\r\n\t]/g, " ").slice(0, 180);
}

app.post("/api/inspect", async (req, res) => {
  try {
    const url = parseHttpUrl(String(req.body?.url || "").trim());
    const platform = detectPlatform(url.hostname);
    const result = {
      platform: platform?.name || "Website link",
      platformId: platform?.id || "other",
      url: url.href,
      title: safeTitle(url.hostname),
      thumbnail: null,
      author: null,
      previewAvailable: false,
      downloadAvailable: false,
      message: "This is a platform page, not a direct media file. Preview/download availability depends on the platform's official permissions and supported APIs."
    };

    // Public oEmbed endpoints provide metadata only; they do not extract or download protected media.
    let endpoint = null;
    if (platform?.id === "youtube") endpoint = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url.href)}`;
    if (platform?.id === "tiktok") endpoint = `https://www.tiktok.com/oembed?url=${encodeURIComponent(url.href)}`;
    if (platform?.id === "vimeo") endpoint = `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url.href)}`;

    if (endpoint) {
      try {
        const r = await fetch(endpoint, { signal: AbortSignal.timeout(7000), headers: { "User-Agent":"OkoSource/1.0" } });
        if (r.ok) {
          const d = await r.json();
          result.title = safeTitle(d.title || result.title);
          result.author = safeTitle(d.author_name || "");
          result.thumbnail = typeof d.thumbnail_url === "string" && d.thumbnail_url.startsWith("https://") ? d.thumbnail_url : null;
          result.previewAvailable = true;
          result.message = "Metadata preview loaded. This platform page is not downloadable through this tool. Use the platform's own download/export feature or an authorized creator-provided media file.";
        }
      } catch {}
    }
    if (platform?.id === "instagram" || platform?.id === "facebook" || platform?.id === "x") {
      result.message = "Link recognized. A public metadata API is not available here without the platform's required permissions or credentials. Use the platform's own save/export tools, or provide a direct media URL you own or are authorized to download.";
    }
    res.json({ ok:true, result });
  } catch (e) {
    res.status(400).json({ ok:false, error:e.message });
  }
});

function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a,b] = ip.split(".").map(Number);
    return a===10 || a===127 || a===0 || (a===169&&b===254) || (a===172&&b>=16&&b<=31) || (a===192&&b===168) || a>=224;
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    return x==="::1" || x==="::" || x.startsWith("fc") || x.startsWith("fd") || x.startsWith("fe80:") || x.startsWith("::ffff:127.") || x.startsWith("::ffff:10.");
  }
  return true;
}
async function assertPublicHost(host) {
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) throw new Error("Local network addresses are not allowed.");
  const ips = await dns.lookup(host, { all:true, verbatim:true });
  if (!ips.length || ips.some(x => isPrivateAddress(x.address))) throw new Error("Private or local network addresses are not allowed.");
}
function safeFilename(value, fallback="media-download") {
  const s = String(value || fallback).replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/\s+/g," ").trim().slice(0,100);
  return s || fallback;
}

app.post("/api/download", async (req, res) => {
  try {
    const url = parseHttpUrl(String(req.body?.url || "").trim());
    await assertPublicHost(url.hostname);
    const response = await fetch(url, { redirect:"manual", signal:AbortSignal.timeout(20_000), headers:{ "User-Agent":"OkoSource/1.0" } });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("The media host returned an invalid redirect.");
      const redirected = parseHttpUrl(new URL(location, url).href);
      await assertPublicHost(redirected.hostname);
      throw new Error("Redirected media links are not supported. Please use the final direct file URL.");
    }
    if (!response.ok) throw new Error(`Media host returned HTTP ${response.status}.`);
    const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!(type.startsWith("video/") || type.startsWith("audio/"))) throw new Error("This URL does not return a direct audio/video file. Platform page links cannot be downloaded here.");
    const length = Number(response.headers.get("content-length") || 0);
    if (length > MAX_BYTES) throw new Error(`File exceeds the ${Math.round(MAX_BYTES/1024/1024)} MB server limit.`);
    const filename = safeFilename(path.basename(decodeURIComponent(url.pathname)) || "media-file");
    res.setHeader("Content-Type", type);
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (length) res.setHeader("Content-Length", String(length));
    let received = 0;
    const stream = Readable.fromWeb(response.body);
    stream.on("data", chunk => {
      received += chunk.length;
      if (received > MAX_BYTES) {
        stream.destroy(new Error("File exceeded the server download limit."));
        res.destroy();
      }
    });
    await pipeline(stream, res);
  } catch (e) {
    if (!res.headersSent && !res.destroyed) res.status(400).json({ ok:false, error:e.message || "Download failed." });
    else if (!res.destroyed) res.destroy();
  }
});

app.get("/health", (_req,res) => res.json({ ok:true, service:"Oko Source", version:"1.0.0" }));
app.get("*", (_req,res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, "0.0.0.0", () => console.log(`Oko Source running on port ${PORT}`));
