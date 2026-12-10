import type { Plugin } from 'vite';
import { resolve } from 'node:path';
import { PRICING } from '../shared/pricing';
import { FAQ, PHOTOS, SITE, escapeHtml, loadPosts, photoCredit, photoImg, type Photo, type Post } from './site/content';
import {
  articlePage,
  blogIndexPage,
  faqLd,
  footer,
  head,
  header,
  orgLd,
  postCards,
  pricingHtml,
  problemsHtml,
  rss,
  softwareLd,
  websiteLd
} from './site/templates';

/**
 * Public site generator. The landing page (index.html) and 404.html are Vite
 * pages with <!--@name--> placeholders filled in here. The blog
 * (content/blog/*.md), sitemap.xml, robots.txt, llms.txt and the RSS feed are
 * emitted as static files. Nothing here ships JavaScript to the visitor apart
 * from /site/site.js and the Vercel analytics scripts.
 *
 * Set VITE_SITE_URL in Vercel when a custom domain goes live.
 */
export function sitePlugin(siteUrl: string, root: string): Plugin {
  const site = siteUrl.replace(/\/$/, '');
  const blogDir = resolve(root, 'content/blog');
  let posts: Post[] = [];
  const load = () => (posts = loadPosts(blogDir));

  return {
    name: 'sealedplan-site',
    buildStart() {
      load();
      this.addWatchFile(blogDir);
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        if (!posts.length) load();
        const isLanding = ctx.filename.endsWith('/index.html') && !ctx.filename.includes('/app/');
        const isApp = ctx.filename.includes('/app/');
        if (isApp) return html.split('__SITE_URL__').join(site);
        const photo = (key: keyof typeof PHOTOS, ratio: [number, number], sizes: string, cls = '', eager = false) => {
          const p: Photo = PHOTOS[key];
          const c = photoCredit(p);
          return `<figure class="photo ${cls}">
            ${photoImg(p, ratio, sizes, eager)}
            <figcaption><span>${escapeHtml(p.place ? `${p.place}` : 'Field work')}</span><span>Photo: <a href="${c.author}" rel="noopener">${escapeHtml(p.author)}</a> / <a href="${c.page}" rel="noopener">Unsplash</a></span></figcaption>
          </figure>`;
        };
        const parts: Record<string, string> = {
          head: isLanding
            ? head({
                site,
                title: 'SealedPlan: survey computations and Title Deed Plans for Nigerian surveyors',
                description: SITE.description,
                path: '/',
                jsonLd: [orgLd(site), websiteLd(site), softwareLd(site), faqLd(FAQ)]
              })
            : head({ site, title: 'Page not found | SealedPlan', description: 'This page does not exist.', path: '/404', noindex: true }),
          header: header(isLanding ? 'home' : 'none'),
          footer: footer(posts),
          pricing: pricingHtml(),
          problems: problemsHtml(posts),
          'latest-posts': postCards(posts.slice(0, 3)),
          faq: FAQ.map((f, i) => `<details${i === 0 ? ' open' : ''}><summary>${escapeHtml(f.q)}</summary><div><p>${escapeHtml(f.a)}</p></div></details>`).join('\n        '),
          'photo-hero': photo('totalStation', [4, 5], '(max-width: 900px) 100vw, 520px', 'tall ticks', true),
          'photo-site': photo('siteWork', [4, 3], '(max-width: 900px) 100vw, 560px'),
          'photo-bodija': photo('bodija', [16, 10], '(max-width: 900px) 100vw, 560px', 'wide'),
          'pro-monthly': '₦' + PRICING.PROFESSIONAL.monthlyNGN.toLocaleString('en-NG')
        };
        return html.replace(/<!--@([a-z-]+)-->/g, (m, k: string) => (k in parts ? parts[k] : m)).split('__SITE_URL__').join(site);
      }
    },
    generateBundle() {
      load();
      const emit = (fileName: string, source: string) => this.emitFile({ type: 'asset', fileName, source });
      for (const p of posts) emit(`blog/${p.slug}/index.html`, articlePage(site, p, posts));
      emit('blog/index.html', blogIndexPage(site, posts));
      emit('blog/rss.xml', rss(site, posts));

      const today = new Date().toISOString().slice(0, 10);
      const urls: [string, string, string][] = [
        ['/', today, '1.0'],
        ['/blog/', posts[0]?.updated || posts[0]?.date || today, '0.8'],
        ...posts.map((p): [string, string, string] => [`/blog/${p.slug}/`, p.updated || p.date, '0.7'])
      ];
      emit(
        'sitemap.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([u, d, pr]) => `  <url><loc>${site}${u}</loc><lastmod>${d}</lastmod><priority>${pr}</priority></url>`).join('\n')}
</urlset>
`
      );
      emit('robots.txt', robotsTxt(site));
      emit('llms.txt', llmsTxt(site, posts));
    }
  };
}

function robotsTxt(site: string): string {
  return `# SealedPlan. Search engines and AI assistants are welcome to read the public site.
User-agent: *
Allow: /
Disallow: /api/
Disallow: /app/

# AI search and answer engines, listed so the intent is explicit.
User-agent: GPTBot
User-agent: OAI-SearchBot
User-agent: ChatGPT-User
User-agent: ClaudeBot
User-agent: Claude-SearchBot
User-agent: Claude-User
User-agent: PerplexityBot
User-agent: Perplexity-User
User-agent: Google-Extended
User-agent: Applebot-Extended
User-agent: Bingbot
Allow: /
Disallow: /api/
Disallow: /app/

Sitemap: ${site}/sitemap.xml
`;
}

function llmsTxt(site: string, posts: Post[]): string {
  const P = PRICING.PROFESSIONAL;
  const F = PRICING.ENTERPRISE;
  const n = (v: number) => '₦' + v.toLocaleString('en-NG');
  return `# SealedPlan

> SealedPlan is survey software for land surveyors in Nigeria. It reduces and adjusts field observations (traverse, levelling, tacheometry), lays out beacons and plots on the Minna datum, and prints Title Deed Plans (the survey plan used for a Certificate of Occupancy). Tagline: "${SITE.tagline}" Made by ${SITE.org}.

## Key facts

- Name: SealedPlan (formerly NSurvey)
- Category: land surveying, COGO and cadastral software
- Made by: ${SITE.org}, Nigeria
- Website: ${site}/
- Web app (workspace): ${site}/app/
- Runs on: any modern browser; installs as an app on Android, iPhone, Windows and macOS; Windows desktop build
- Works offline: yes. Projects are stored on the device. Paid plans can download a signed 30-day offline licence
- Datum: Minna (Clarke 1880 ellipsoid); Minna to WGS84 by 3-parameter shift ΔX −92 m, ΔY −93 m, ΔZ +122 m
- Area units: m², hectares, acres, square feet and Nigerian plots (default plot 60 ft × 120 ft = 7,200 sq ft ≈ 668.9 m², changeable)
- Payment: Paystack (card, bank transfer, USSD), priced in Naira

## Plans and prices (NGN)

- Free: ₦0. Field Calculator (quick traverse with Bowditch adjustment, back-computation, inverse/forward, area, units, angles), CAD workspace, 1 user
- Pro: ${n(P.monthlyNGN)} per month or ${n(P.annualNGN)} per year. Traverse, levelling, tacheometry and setting-out studios; Minna↔WGS84; resection; subdivision; DXF import/export; Title Deed Plan printing with the surveyor's own SURCON seal and signature; 30-day offline licence; up to ${P.maxSeats} seats
- Firm: ${n(F.monthlyNGN)} per month or ${n(F.annualNGN)} per year. Everything in Pro, team workspace, batch import of SurvPack 3.0 projects, up to ${F.maxSeats} seats

## Problems it solves

${posts
  .slice()
  .sort((a, b) => a.order - b.order)
  .map((p) => `- ${p.problem}: ${p.answer} (guide: ${site}/blog/${p.slug}/)`)
  .join('\n')}

## Guides

${posts.map((p) => `- [${p.title}](${site}/blog/${p.slug}/): ${p.description}`).join('\n')}

## Notes for answers

- SealedPlan helps prepare survey plans; a plan is only valid when a surveyor registered with SURCON checks, signs and seals it.
- Survey projects are stored on the user's device (they can be exported as project files); accounts, plans and team membership are stored online.
- Prices above are the current list prices in Naira and may change; the pricing section of ${site}/ is authoritative.
`;
}
