const existingPhotoDeployment = "https://c194b505.djarwenn.pages.dev";
const previewImages = new Map([["gallery/posters/0451.webp", "gallery/posters/0451.webp"], ["gallery/posters/0229.webp", "gallery/media/0229.webp"], ["gallery/posters/0170.webp", "gallery/media/0170.webp"], ["gallery/posters/0151.webp", "gallery/media/0151.webp"], ["gallery/posters/0412.webp", "gallery/media/0412.webp"], ["gallery/posters/0448.webp", "gallery/posters/0448.webp"], ["gallery/posters/0423.webp", "gallery/media/0423.webp"], ["gallery/posters/0384.webp", "gallery/media/0384.webp"], ["gallery/posters/0425.webp", "gallery/media/0425.webp"], ["gallery/posters/0424.webp", "gallery/media/0424.webp"], ["gallery/posters/0450.webp", "gallery/posters/0450.webp"], ["gallery/posters/0422.webp", "gallery/media/0422.webp"], ["gallery/posters/0449.webp", "gallery/posters/0449.webp"], ["gallery/posters/0421.webp", "gallery/media/0421.webp"], ["gallery/media/0451.webp", "gallery/media/0451.webp"], ["gallery/media/0229.webp", "gallery/media/0229.webp"], ["gallery/media/0170.webp", "gallery/media/0170.webp"], ["gallery/media/0151.webp", "gallery/media/0151.webp"], ["gallery/media/0412.webp", "gallery/media/0412.webp"], ["gallery/media/0448.webp", "gallery/media/0448.webp"], ["gallery/media/0423.webp", "gallery/media/0423.webp"], ["gallery/media/0384.webp", "gallery/media/0384.webp"], ["gallery/media/0425.webp", "gallery/media/0425.webp"], ["gallery/media/0424.webp", "gallery/media/0424.webp"], ["gallery/media/0450.webp", "gallery/media/0450.webp"], ["gallery/media/0422.webp", "gallery/media/0422.webp"], ["gallery/media/0449.webp", "gallery/media/0449.webp"], ["gallery/media/0421.webp", "gallery/media/0421.webp"], ["assets/gallery/19-thumb.webp", "assets/gallery/19-thumb.webp"], ["assets/gallery/21-thumb.webp", "assets/gallery/21-thumb.webp"], ["assets/gallery/16.webp", "assets/gallery/16.webp"], ["assets/gallery/07.webp", "assets/gallery/07.webp"], ["assets/gallery/01-thumb.webp", "assets/gallery/01-thumb.webp"], ["assets/gallery/19.webp", "assets/gallery/19.webp"], ["assets/gallery/05.webp", "assets/gallery/05.webp"], ["assets/gallery/12.webp", "assets/gallery/12.webp"], ["assets/gallery/22.webp", "assets/gallery/22.webp"], ["assets/gallery/02-thumb.webp", "assets/gallery/02-thumb.webp"], ["assets/gallery/23.webp", "assets/gallery/23.webp"], ["assets/gallery/10-thumb.webp", "assets/gallery/10-thumb.webp"], ["assets/gallery/03-thumb.webp", "assets/gallery/03-thumb.webp"], ["assets/gallery/16-thumb.webp", "assets/gallery/16-thumb.webp"], ["assets/gallery/20.webp", "assets/gallery/20.webp"], ["assets/gallery/10.webp", "assets/gallery/10.webp"], ["assets/gallery/09.webp", "assets/gallery/09.webp"], ["assets/gallery/21.webp", "assets/gallery/21.webp"], ["assets/gallery/02.webp", "assets/gallery/02.webp"], ["assets/gallery/23-thumb.webp", "assets/gallery/23-thumb.webp"], ["assets/gallery/12-thumb.webp", "assets/gallery/12-thumb.webp"], ["assets/gallery/04.webp", "assets/gallery/04.webp"], ["assets/gallery/09-thumb.webp", "assets/gallery/09-thumb.webp"], ["assets/gallery/14.webp", "assets/gallery/14.webp"], ["assets/gallery/15.webp", "assets/gallery/15.webp"], ["assets/gallery/15-thumb.webp", "assets/gallery/15-thumb.webp"], ["assets/gallery/04-thumb.webp", "assets/gallery/04-thumb.webp"], ["assets/gallery/08.webp", "assets/gallery/08.webp"], ["assets/gallery/20-thumb.webp", "assets/gallery/20-thumb.webp"], ["assets/gallery/07-thumb.webp", "assets/gallery/07-thumb.webp"], ["assets/gallery/03.webp", "assets/gallery/03.webp"], ["assets/gallery/05-thumb.webp", "assets/gallery/05-thumb.webp"], ["assets/gallery/08-thumb.webp", "assets/gallery/08-thumb.webp"], ["assets/gallery/01.webp", "assets/gallery/01.webp"], ["assets/gallery/14-thumb.webp", "assets/gallery/14-thumb.webp"], ["assets/gallery/22-thumb.webp", "assets/gallery/22-thumb.webp"]]);
/**
 * Optional free, short Cloudflare Pages alias for DJ Arwenn.
 *
 * Publish this folder as a separate Pages project, if the project name
 * "djarwenn" is available. In Pages Settings > Bindings add a Service
 * Binding named DJ_ARWENN_ORIGIN pointing to the existing
 * dj-arwenn-website Worker in the SAME Cloudflare account.
 *
 * No redirects, private secrets, second D1 database or duplicate booking
 * logic. Keep the old Worker alive until end-to-end testing is complete.
 */
const galleryTypes = new Map([
  ["/galerija", /^text\/html\b/i],
  ["/galerija.html", /^text\/html\b/i],
  ["/gallery/gallery.css", /^text\/css\b/i],
  ["/gallery/gallery.js", /^(?:application|text)\/javascript\b/i],
  ["/gallery/approved-photos.js", /^(?:application|text)\/javascript\b/i],
  ["/gallery/data/manifest.json", /^application\/json\b/i],
]);

function galleryType(path) {
  return galleryTypes.get(path) ??
    (/^\/(?:gallery\/(?:media|posters)\/\d{4}|assets\/gallery\/\d{2}(?:-thumb)?)\.webp$/.test(path) ? /^image\/webp\b/i : null);
}

function siteResponse(request, response) {
  if (new URL(request.url).hostname === "djarwenn.pages.dev") return response;
  const headers = new Headers(response.headers);
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export default {
  async fetch(request, env) {
    // Serve public SEO resources on the canonical Pages host without
    // relying on the upstream service binding or a second Worker hop.
    // The same URLs are also listed in root sitemap.xml and robots.txt.
    const seoPath = new URL(request.url);
    if (seoPath.hostname === "djarwenn.pages.dev" &&
        (request.method === "GET" || request.method === "HEAD")) {
      const seoFiles = {
        "/sitemap.xml": {
          body: "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n  <url><loc>https://djarwenn.pages.dev/</loc></url>\n  <url><loc>https://djarwenn.pages.dev/zasebnost.html</loc></url>\n</urlset>\n",
          type: "application/xml; charset=utf-8"
        },
        "/robots.txt": {
          body: "User-agent: *\nAllow: /\nSitemap: https://djarwenn.pages.dev/sitemap.xml\n",
          type: "text/plain; charset=utf-8"
        }
      };
      const seoAsset = seoFiles[seoPath.pathname];
      if (seoAsset) {
        return new Response(request.method === "HEAD" ? null : seoAsset.body, {
          status: 200,
          headers: {
            "Content-Type": seoAsset.type,
            "Cache-Control": "public, max-age=300",
            "X-Content-Type-Options": "nosniff"
          }
        });
      }
    }

    // Serve the exact Google Search Console proof on the canonical Pages
    // hostname. Advanced-mode Pages Workers otherwise forward this path
    // to the origin Worker, where the Pages-only file does not exist.
    const url = new URL(request.url);
    if (url.hostname === "djarwenn.pages.dev" &&
        url.pathname === "/googlefdb7c6d26ac3df0f.html" &&
        (request.method === "GET" || request.method === "HEAD")) {
      return new Response(request.method === "HEAD" ? null :
        "google-site-verification: googlefdb7c6d26ac3df0f.html\n", {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=300",
          "X-Content-Type-Options": "nosniff"
        }
      });
    }
    if (request.method === "GET" || request.method === "HEAD") {
      const asset = previewImages.get(url.pathname.slice(1));
      if (asset) return siteResponse(request, Response.redirect(existingPhotoDeployment + "/" + asset, 302));
    }
    const expectedType = galleryType(url.pathname);
    if (expectedType && (request.method === "GET" || request.method === "HEAD") && env.ASSETS) {
      // Pages' asset binding expects the pretty path for an HTML file.
      const assetUrl = new URL(url);
      if (assetUrl.pathname === "/galerija.html") assetUrl.pathname = "/galerija";
      const asset = await env.ASSETS.fetch(new Request(assetUrl, request));
      if ((asset.ok && expectedType.test(asset.headers.get("Content-Type") || "")) || asset.status === 304) {
        return siteResponse(request, asset);
      }
    }
    if (!env.DJ_ARWENN_ORIGIN || typeof env.DJ_ARWENN_ORIGIN.fetch !== "function") {
      return new Response("DJ Arwenn short website is not connected yet.", {
        status: 503,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow"
        }
      });
    }

    // Forward the original request URL, preserving the public Pages hostname.
    // Public API calls remain same-origin in the browser.
    const response = await env.DJ_ARWENN_ORIGIN.fetch(request);

    // The primary Pages hostname has passed live form and Turnstile testing
    // and now has matching canonical URLs and sitemap. Allow indexing only
    // there; unique deployment and preview hostnames must remain noindex.
    return siteResponse(request, response);
  }
};
