import { createFileRoute } from "@tanstack/react-router";
import { ARTICLES } from "@/content/articles";
import { SITE } from "@/lib/site";

const PAGES = ["/", "/tools", "/tools/subject-line-generator", "/tools/tone-checker", "/tools/email-signature-generator", "/blog", "/about", "/contact", "/privacy-policy", "/terms", "/disclaimer", "/sitemap"];

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: () => {
        const urls = [
          ...PAGES.map((p) => `<url><loc>${SITE.url}${p}</loc><changefreq>weekly</changefreq><priority>${p === "/" ? "1.0" : "0.7"}</priority></url>`),
          ...ARTICLES.map((a) => `<url><loc>${SITE.url}/blog/${a.slug}</loc><lastmod>${a.date}</lastmod><priority>0.8</priority></url>`),
        ];
        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>`;
        return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
      },
    },
  },
});
