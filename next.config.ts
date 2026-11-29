import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  typedRoutes: true,
  // pdfkit は、自分のフォルダにある標準フォントの定義(data/Helvetica.afm など)を実行時に読む。
  // バンドルに巻き込むとそのファイルが見つからず、PDF 生成が ENOENT で失敗する(2026-11-29 に確認)。
  // そのため pdfkit はバンドルせず、node_modules からそのまま読み込ませる。
  serverExternalPackages: ["pdfkit"],
  // PDF生成 API ルート(Node ランタイム)で public/stamps と public/fonts の
  // バイナリファイルを読み込むため、Vercel の serverless function bundle に
  // 明示的に含める。
  outputFileTracingIncludes: {
    "/api/estimates/[id]/pdf": [
      "./public/stamps/**/*",
      "./public/fonts/**/*",
    ],
    "/api/invoices/[id]/pdf": [
      "./public/stamps/**/*",
      "./public/fonts/**/*",
    ],
  },
};

export default nextConfig;
