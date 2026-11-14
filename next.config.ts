import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pacotes nativos / com workers: rodam com require do Node, fora do bundle.
  serverExternalPackages: ["tesseract.js", "sharp", "unpdf", "@napi-rs/canvas", "@tesseract.js-data/por"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "camera=(self), geolocation=(), microphone=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
