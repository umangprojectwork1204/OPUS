import type { NextConfig } from "next";

// Static export: the whole site is plain HTML/JS/CSS and can be hosted for free
// (Vercel Hobby, Netlify, Cloudflare Pages, GitHub Pages).
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  trailingSlash: true,
};

export default nextConfig;
