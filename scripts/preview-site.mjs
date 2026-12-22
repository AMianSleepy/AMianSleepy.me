#!/usr/bin/env node
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const SITE_DIR = path.join(process.cwd(), "_site");
const PORT = Number(process.env.PORT || 4173);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".task": "application/octet-stream",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
};

if (!fs.existsSync(SITE_DIR)) {
  console.error("[blog:preview] 未找到 _site/ 目录，请先运行 npm run blog:build");
  process.exit(1);
}

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || "/", `http://localhost:${PORT}`);
  if (reqUrl.pathname.toLowerCase() === "/christmas") {
    res.writeHead(302, { Location: `/christmas/${reqUrl.search}` });
    res.end();
    return;
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(reqUrl.pathname);
  } catch {
    res.writeHead(400);
    res.end("Bad Request");
    return;
  }

  let filePath = path.join(SITE_DIR, decodedPath);
  const rel = path.relative(SITE_DIR, filePath);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    if (!reqUrl.pathname.endsWith("/")) {
      res.writeHead(302, { Location: `${reqUrl.pathname}/${reqUrl.search}` });
      res.end();
      return;
    }
    filePath = path.join(filePath, "index.html");
  } else if (!fs.existsSync(filePath) && fs.existsSync(`${filePath}.html`)) {
    filePath = `${filePath}.html`;
  }

  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("404 Not Found");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": contentType });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[blog:preview] 正在预览 _site/：http://localhost:${PORT}/blog/`);
  console.log(`[blog:preview] 数据契约：http://localhost:${PORT}/blog/posts.json`);
  console.log(`[blog:preview] Agent 索引：http://localhost:${PORT}/blog/llms.txt`);
});
