import { PRICING, TIER_LABEL } from '../../shared/pricing';
import { PHOTOS, SITE, escapeHtml, photoCredit, type Photo, type Post } from './content';

const naira = (n: number) => '₦' + n.toLocaleString('en-NG');

export const FONTS = `<link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">`;

/** Vercel Web Analytics + Speed Insights for plain HTML pages (served from our own domain). */
export const ANALYTICS = `<script defer src="/_vercel/insights/script.js"></script>
    <script defer src="/_vercel/speed-insights/script.js"></script>`;

export interface HeadOpts {
  site: string;
  title: string;
  description: string;
  path: string; // e.g. "/blog/foo/"
  type?: 'website' | 'article';
  image?: string;
  jsonLd?: object[];
  published?: string;
  modified?: string;
  noindex?: boolean;
}

export function head(o: HeadOpts): string {
  const url = o.site + o.path;
  const image = o.image || `${o.site}/og.png`;
  const ld = (o.jsonLd || []).map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, '\\u003c')}</script>`).join('\n    ');
  return `<meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(o.title)}</title>
    <meta name="description" content="${escapeHtml(o.description)}">
    <link rel="canonical" href="${url}">
    ${o.noindex ? '<meta name="robots" content="noindex">' : '<meta name="robots" content="index, follow, max-image-preview:large">'}
    <meta name="theme-color" content="#0b1120">
    <link rel="icon" type="image/svg+xml" href="/icons/icon.svg">
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
    <link rel="alternate" type="application/rss+xml" title="SealedPlan blog" href="${o.site}/blog/rss.xml">
    <meta property="og:site_name" content="${SITE.name}">
    <meta property="og:locale" content="${SITE.locale}">
    <meta property="og:type" content="${o.type || 'website'}">
    <meta property="og:title" content="${escapeHtml(o.title)}">
    <meta property="og:description" content="${escapeHtml(o.description)}">
    <meta property="og:url" content="${url}">
    <meta property="og:image" content="${image}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${escapeHtml(o.title)}">
    <meta name="twitter:description" content="${escapeHtml(o.description)}">
    <meta name="twitter:image" content="${image}">
    ${o.published ? `<meta property="article:published_time" content="${o.published}">` : ''}
    ${o.modified ? `<meta property="article:modified_time" content="${o.modified}">` : ''}
    ${FONTS}
    <link rel="stylesheet" href="/site/site.css">
    <script src="/site/site.js" defer></script>
    ${ANALYTICS}
    ${ld}`;
}

export function header(active: 'home' | 'blog' | 'none' = 'none'): string {
  const home = active === 'home';
  const pre = home ? '' : '/';
  return `<a class="skip" href="#main">Skip to content</a>
  <header class="site-header">
    <div class="wrap">
      <a class="brand" href="/" aria-label="SealedPlan home"><img src="/icons/icon.svg" alt="" width="30" height="30"><span>Sealed<b>Plan</b></span></a>
      <nav class="nav" aria-label="Main">
        <a href="${pre}#problems">What it solves</a>
        <a href="${pre}#pricing">Pricing</a>
        <a href="${pre}#faq">FAQ</a>
        <a class="keep" href="/blog/"${active === 'blog' ? ' aria-current="page"' : ''}>Blog</a>
        <a class="btn btn-primary" href="/app/" data-cta="start">Start free</a>
      </nav>
    </div>
  </header>`;
}

export function footer(posts: Post[]): string {
  return `<footer class="site-footer">
    <div class="wrap">
      <div class="cols">
        <div>
          <a class="brand" href="/"><img src="/icons/icon.svg" alt="" width="30" height="30"><span>Sealed<b>Plan</b></span></a>
          <p style="margin-top:14px">${SITE.tagline}<br>Survey software for Nigerian land surveyors, by ${SITE.org}.</p>
        </div>
        <div>
          <h4>Product</h4>
          <ul>
            <li><a href="/app/">Open the workspace</a></li>
            <li><a href="/#pricing">Pricing</a></li>
            <li><a href="/#faq">FAQ</a></li>
          </ul>
        </div>
        <div>
          <h4>Guides</h4>
          <ul>
            ${posts.slice(0, 4).map((p) => `<li><a href="/blog/${p.slug}/">${escapeHtml(shortTitle(p.title))}</a></li>`).join('\n            ')}
            <li><a href="/blog/">All articles</a></li>
          </ul>
        </div>
        <div>
          <h4>For machines</h4>
          <ul>
            <li><a href="/llms.txt">llms.txt</a></li>
            <li><a href="/sitemap.xml">Sitemap</a></li>
            <li><a href="/blog/rss.xml">RSS feed</a></li>
          </ul>
        </div>
      </div>
      <p class="credits">© ${new Date().getFullYear()} ${SITE.org}. <a href="/credits/">Credits</a></p>
    </div>
  </footer>`;
}

const shortTitle = (t: string) => (t.length > 46 ? t.split(/[:?]/)[0] : t);

export function pricingHtml(): string {
  const P = PRICING.PROFESSIONAL;
  const F = PRICING.ENTERPRISE;
  return `<div class="plans">
        <div class="plan">
          <h3>${TIER_LABEL.COMMUNITY}</h3>
          <p class="who">For checking computations on site and learning the workspace.</p>
          <div class="price">₦0</div>
          <div class="alt">no card needed</div>
          <ul>
            <li>Field Calculator: traverse, back-calc, inverse, area, units, angles</li>
            <li>Areas in m², hectares, acres and plots</li>
            <li>CAD workspace with beacons and plots</li>
            <li>Projects saved on your device, works offline</li>
            <li>1 user</li>
          </ul>
          <a class="btn" href="/app/" data-cta="start">Start free</a>
        </div>
        <div class="plan featured">
          <h3>${TIER_LABEL.PROFESSIONAL}</h3>
          <p class="who">For a registered surveyor producing plans.</p>
          <div class="price">${naira(P.monthlyNGN)}<small> / month</small></div>
          <div class="alt">or ${naira(P.annualNGN)} / year (2 months free)</div>
          <ul>
            <li>Everything in Free</li>
            <li>Traverse, levelling, tacheometry and setting-out studios</li>
            <li>Minna ↔ WGS84 transformation, resection, subdivision</li>
            <li>Title Deed Plan printing with your SURCON seal and signature</li>
            <li>DXF import and export</li>
            <li>30-day offline licence for sites without network</li>
            <li>Team workspace for up to ${P.maxSeats} people</li>
          </ul>
          <a class="btn btn-primary" href="/app/">Get Pro</a>
        </div>
        <div class="plan">
          <h3>${TIER_LABEL.ENTERPRISE}</h3>
          <p class="who">For a survey firm with a team and old project archives.</p>
          <div class="price">${naira(F.monthlyNGN)}<small> / month</small></div>
          <div class="alt">or ${naira(F.annualNGN)} / year</div>
          <ul>
            <li>Everything in Pro</li>
            <li>Team workspace for up to ${F.maxSeats} people</li>
            <li>Batch import of SurvPack 3.0 projects</li>
          </ul>
          <a class="btn" href="/app/">Get Firm</a>
        </div>
      </div>
      <p class="pay-note">Prices in Naira. You pay through Paystack by card, bank transfer or USSD, and the plan starts as soon as the payment is confirmed.</p>`;
}

export function postCards(posts: Post[]): string {
  return posts
    .map(
      (p) => `<a class="post-card" href="/blog/${p.slug}/">
          <span class="meta">${fmtDate(p.date)} · ${Math.max(2, Math.round(p.words / 220))} min read</span>
          <h3>${escapeHtml(p.title)}</h3>
          <p>${escapeHtml(p.description)}</p>
        </a>`
    )
    .join('\n        ');
}

export function problemsHtml(posts: Post[]): string {
  return posts
    .slice()
    .sort((a, b) => a.order - b.order)
    .map(
      (p, i) => `<div class="problem">
          <span class="no">${String(i + 1).padStart(2, '0')}</span>
          <h3>${escapeHtml(p.problem)}</h3>
          <p>${escapeHtml(p.answer)}</p>
          <a href="/blog/${p.slug}/">Read: ${escapeHtml(p.title)}</a>
        </div>`
    )
    .concat(
      posts.length % 2
        ? [`<div class="problem">
          <span class="no">+</span>
          <h3>Try it on your own field book</h3>
          <p>The Field Calculator is free and needs no account. Enter the bearings and distances from your last job and see the misclosure, the adjusted coordinates and the area in plots and acres.</p>
          <a href="/app/">Open the Field Calculator</a>
        </div>`]
        : []
    )
    .join('\n        ');
}

export function fmtDate(d: string): string {
  return new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/* ───────── JSON-LD ───────── */

export function orgLd(site: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${site}/#org`,
    name: SITE.org,
    url: `${site}/`,
    logo: `${site}/icons/icon-512.png`,
    areaServed: 'NG',
    brand: { '@type': 'Brand', name: SITE.name, slogan: SITE.tagline }
  };
}

export function websiteLd(site: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${site}/#website`,
    name: SITE.name,
    url: `${site}/`,
    inLanguage: 'en-NG',
    publisher: { '@id': `${site}/#org` }
  };
}

export function softwareLd(site: string) {
  const offer = (name: string, price: number, period: string) => ({
    '@type': 'Offer',
    name,
    price,
    priceCurrency: 'NGN',
    ...(period ? { priceSpecification: { '@type': 'UnitPriceSpecification', price, priceCurrency: 'NGN', billingDuration: period, unitText: period === 'P1M' ? 'month' : 'year' } } : {})
  });
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    '@id': `${site}/#app`,
    name: SITE.name,
    alternateName: 'NSurvey',
    description: SITE.description,
    slogan: SITE.tagline,
    url: `${site}/`,
    installUrl: `${site}/app/`,
    applicationCategory: 'BusinessApplication',
    applicationSubCategory: 'Land surveying and cadastral software',
    operatingSystem: 'Web browser, Android, iOS, Windows, macOS',
    inLanguage: 'en-NG',
    countriesSupported: 'NG',
    screenshot: [`${site}/landing/workspace.webp`, `${site}/landing/title-deed-plan.webp`, `${site}/landing/field-calculator.webp`],
    featureList: [
      'Traverse reduction with Bowditch and Transit adjustment',
      'Back-computation of bearings and distances from coordinates',
      'Minna (Clarke 1880) to WGS84 datum transformation',
      'Areas in square metres, hectares, acres and Nigerian plots',
      'Title Deed Plan printing for Certificate of Occupancy applications',
      'Spirit levelling, tacheometry, contours and setting-out',
      'Parcel subdivision and estate layout',
      'DXF import and export',
      'Works offline in the field'
    ],
    publisher: { '@id': `${site}/#org` },
    offers: [
      offer('Free', 0, ''),
      offer('Pro (monthly)', PRICING.PROFESSIONAL.monthlyNGN, 'P1M'),
      offer('Pro (yearly)', PRICING.PROFESSIONAL.annualNGN, 'P1Y'),
      offer('Firm (monthly)', PRICING.ENTERPRISE.monthlyNGN, 'P1M'),
      offer('Firm (yearly)', PRICING.ENTERPRISE.annualNGN, 'P1Y')
    ]
  };
}

export function faqLd(items: { q: string; a: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((i) => ({ '@type': 'Question', name: i.q, acceptedAnswer: { '@type': 'Answer', text: i.a } }))
  };
}

export function articleLd(site: string, p: Post) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: p.title,
    description: p.description,
    abstract: p.answer,
    datePublished: p.date,
    dateModified: p.updated || p.date,
    inLanguage: 'en-NG',
    mainEntityOfPage: `${site}/blog/${p.slug}/`,
    image: `${site}/og.png`,
    keywords: p.tags.join(', '),
    wordCount: p.words,
    author: { '@type': 'Organization', name: `${SITE.name} team`, url: `${site}/` },
    publisher: { '@id': `${site}/#org`, '@type': 'Organization', name: SITE.org, logo: { '@type': 'ImageObject', url: `${site}/icons/icon-512.png` } },
    about: { '@id': `${site}/#app` }
  };
}

export function breadcrumbLd(site: string, trail: [string, string][]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: site + path }))
  };
}

/* ───────── Pages ───────── */

export function articlePage(site: string, p: Post, all: Post[]): string {
  const others = all.filter((o) => o.slug !== p.slug).slice(0, 2);
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    ${head({
      site,
      title: `${p.title} | SealedPlan`,
      description: p.description,
      path: `/blog/${p.slug}/`,
      type: 'article',
      published: p.date,
      modified: p.updated || p.date,
      jsonLd: [articleLd(site, p), breadcrumbLd(site, [['Home', '/'], ['Blog', '/blog/'], [p.title, `/blog/${p.slug}/`]])]
    })}
  </head>
  <body>
  ${header('blog')}
  <main id="main" class="article">
    <article class="wrap">
      <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/blog/">Blog</a></nav>
      <header>
        <h1>${escapeHtml(p.title)}</h1>
        <p class="summary">${escapeHtml(p.description)}</p>
        <p class="meta">${fmtDate(p.date)}${p.updated ? ` · updated ${fmtDate(p.updated)}` : ''} · ${Math.max(2, Math.round(p.words / 220))} min read · SealedPlan team</p>
      </header>
      <div class="answer"><strong>Short answer.</strong> ${escapeHtml(p.answer)}</div>
      <div class="prose">
        ${p.html}
      </div>
      <aside class="article-cta">
        <p><strong>SealedPlan</strong> is survey software for Nigerian land surveyors: traverse and levelling reductions, Minna datum, plots and acres, and Title Deed Plans. The Field Calculator is free.</p>
        <a class="btn btn-primary" href="/app/" data-cta="start">Start free</a>
      </aside>
      ${
        others.length
          ? `<section style="padding:56px 0 0;border:0">
        <p class="label">Keep reading</p>
        <div class="posts all">
        ${postCards(others)}
        </div>
      </section>`
          : ''
      }
    </article>
  </main>
  ${footer(all)}
  </body>
</html>
`;
}

export function blogIndexPage(site: string, posts: Post[]): string {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    ${head({
      site,
      title: 'Blog: survey computations, plans and field work in Nigeria | SealedPlan',
      description:
        'Practical guides for Nigerian land surveyors: traverse misclosure, back-computation, Minna to WGS84, plots and acres, Title Deed Plans, estate layouts and offline field work.',
      path: '/blog/',
      jsonLd: [
        breadcrumbLd(site, [['Home', '/'], ['Blog', '/blog/']]),
        {
          '@context': 'https://schema.org',
          '@type': 'Blog',
          name: 'SealedPlan blog',
          url: `${site}/blog/`,
          publisher: { '@id': `${site}/#org` },
          blogPost: posts.map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: `${site}/blog/${p.slug}/`, datePublished: p.date }))
        }
      ]
    })}
  </head>
  <body>
  ${header('blog')}
  <main id="main" class="article" style="padding-bottom:88px">
    <div class="wrap" style="max-width:var(--wrap)">
      <p class="label">Blog</p>
      <h1>Notes from the field book</h1>
      <p class="muted" style="max-width:40em;font-size:1.1rem;margin-bottom:40px">Practical guides on the problems that slow survey jobs down in Nigeria, from a misclosed traverse to a plan that the Surveyor-General's office sends back. Each one shows the working, then how SealedPlan handles it.</p>
      <div class="posts all">
        ${postCards(posts)}
      </div>
    </div>
  </main>
  ${footer(posts)}
  </body>
</html>
`;
}

export function rss(site: string, posts: Post[]): string {
  const items = posts
    .map(
      (p) => `  <item>
    <title>${escapeHtml(p.title)}</title>
    <link>${site}/blog/${p.slug}/</link>
    <guid>${site}/blog/${p.slug}/</guid>
    <pubDate>${new Date(p.date + 'T08:00:00Z').toUTCString()}</pubDate>
    <description>${escapeHtml(p.description)}</description>
  </item>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
  <title>SealedPlan blog</title>
  <link>${site}/blog/</link>
  <description>Guides for Nigerian land surveyors from the SealedPlan team.</description>
  <language>en-NG</language>
${items}
</channel>
</rss>
`;
}

export function creditsPage(site: string, posts: Post[]): string {
  const rows = (Object.values(PHOTOS) as Photo[])
    .map((p) => {
      const c = photoCredit(p);
      return `<li><a href="${c.page}" rel="noopener">${escapeHtml(p.alt)}</a>, photo by <a href="${c.author}" rel="noopener">${escapeHtml(p.author)}</a> on Unsplash${p.place ? ` (${escapeHtml(p.place)})` : ''}.</li>`;
    })
    .join('\n          ');
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    ${head({ site, title: 'Credits | SealedPlan', description: 'Credits for the photographs used on the SealedPlan website.', path: '/credits/' })}
  </head>
  <body>
  ${header('none')}
  <main id="main" class="article">
    <div class="wrap">
      <p class="label">Credits</p>
      <h1>Photo credits</h1>
      <p class="summary">Product images on this site are real screenshots of SealedPlan. The photographs come from Unsplash and are used under the Unsplash License. Thank you to the photographers.</p>
      <div class="prose">
        <ul>
          ${rows}
        </ul>
      </div>
    </div>
  </main>
  ${footer(posts)}
  </body>
</html>
`;
}
