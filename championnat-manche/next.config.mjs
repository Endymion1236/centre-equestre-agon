/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Pas d'indexation : outil réservé aux clubs du championnat.
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }] }];
  },
};
export default nextConfig;
