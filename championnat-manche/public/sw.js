// Service worker minimal : rend le site installable sans rien mettre en cache
// (les horaires doivent toujours venir du direct).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
