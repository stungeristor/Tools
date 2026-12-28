let PRJ_ROOT_S = "./";

const CACHE_NAME = "tools-cache-v1";
const META_CACHE_NAME = "tools-cache-meta-v1";

const CACHE_MAP = {
  files: [
    "",
    "index.html",
    "icom.html",
    "note.html",
    "player.html",
    "service-worker.js",
    "service-worker-register.js"
  ],
  icons: [
    "icom-manifest.json",
    "note-manifest.json",
    "tools-manifest.json",
    "video-player-manifest.json",
    "tool-icon-16.png",
    "tool-icon-32.png",
    "tool-icon-192.png",
    "tool-icon-512.png"
  ].map(path => `icon/${path}`)
};

const FILES_TO_CACHE = [
  ...CACHE_MAP.files,
  ...CACHE_MAP.icons
].map(path => `${PRJ_ROOT_S}${path}`);

async function precacheFiles(cache, paths) {
  await Promise.all(
    paths.map(async path => {
      try {
        const response = await fetch(path, { cache: "no-cache" });
        if (!response.ok) {
          console.warn("SKIP CACHE (status):", path, response.status);
          return;
        }
        await cache.put(path, response);
      } catch (error) {
        console.warn("SKIP CACHE (error):", path, error);
      }
    })
  );
}

// INSTALL
self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      precacheFiles(cache, FILES_TO_CACHE)
    )
  );

  self.skipWaiting();
});

// ACTIVATE
self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => key !== CACHE_NAME)
          .map(key => caches.delete(key))
      )
    )
  );

  self.clients.claim();
});

// FETCH: NETWORK FIRST, CACHE FALLBACK
self.addEventListener("fetch", event => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Only handle same-origin requests.
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then(response => {
        if (response.ok) {
          const copy = response.clone();

          caches.open(CACHE_NAME).then(cache =>
            cache.put(request, copy)
          );
        }

        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);

        return cached || new Response(
          "Offline: resource not available.",
          {
            status: 503,
            headers: {
              "Content-Type": "text/plain"
            }
          }
        );
      })
  );
});

// UPDATE ALL CACHED FILES
async function updateCache() {
    const cache = await caches.open(CACHE_NAME);
    const metaCache = await caches.open(META_CACHE_NAME);

    await Promise.all(
        FILES_TO_CACHE.map(async path => {
            const url = new URL(
                path,
                self.registration.scope
            ).href;

            const metaURL = new URL(
                `.__sw_meta__/${encodeURIComponent(url)}`,
                self.registration.scope
            ).href;

            try {
                const oldMetaResponse =
                    await metaCache.match(metaURL);

                const oldMeta = oldMetaResponse
                    ? await oldMetaResponse.json()
                    : {};

                const response = await fetch(url, {
                    cache: "no-cache"
                });

                if (!response.ok) return;

                const newETag = response.headers.get("ETag");
                const newLastModified =
                    response.headers.get("Last-Modified");

                const unchanged =
                    oldMetaResponse &&
                    (
                        (newETag && newETag === oldMeta.etag) ||
                        (
                            !newETag &&
                            newLastModified &&
                            newLastModified === oldMeta.lastModified
                        )
                    );

                if (unchanged) {
                    console.log("UNCHANGED:", path);
                    return;
                }

                await cache.put(url, response.clone());

                await metaCache.put(
                    metaURL,
                    new Response(
                        JSON.stringify({
                            etag: newETag,
                            lastModified: newLastModified
                        }),
                        {
                            headers: {
                                "Content-Type": "application/json"
                            }
                        }
                    )
                );

                console.log("UPDATED:", path);

            } catch (error) {
                console.warn("UPDATE FAILED:", path, error);
            }
        })
    );
}

self.addEventListener("message", event => {
    if (event.data === "UPDATE_CACHE") {
        event.waitUntil(updateCache());
    }
});


// RECEIVE UPDATE REQUEST
self.addEventListener("message", event => {
  if (event.data === "UPDATE_CACHE") {
    event.waitUntil(updateCache());
  }
});