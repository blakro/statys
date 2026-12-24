/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Aucune image à redimensionner : le service d'optimisation reste fermé.
  images: { unoptimized: true },
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=()" },
      ],
    },
  ],
  // Proxifie l'API Python : en dev vers uvicorn (port 8000), en production
  // vers la fonction serverless Python déployée par Vercel (api/index.py).
  rewrites: async () => [
    {
      source: "/api/py/:path*",
      destination:
        process.env.NODE_ENV === "development"
          ? "http://127.0.0.1:8000/api/py/:path*"
          : "/api/",
    },
  ],
};

export default nextConfig;
