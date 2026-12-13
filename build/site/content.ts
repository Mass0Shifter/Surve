import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { marked } from 'marked';

/** Facts about the product and company, used in page copy, JSON-LD and llms.txt. */
export const SITE = {
  name: 'SealedPlan',
  tagline: 'From field book to sealed plan.',
  description:
    'Survey computations, cadastral layouts and Title Deed Plans for Nigerian land surveyors. Traverse adjustment, Minna datum, plots and acres, and offline field work.',
  org: 'Nacham Tech',
  country: 'NG',
  locale: 'en_NG'
};

/** Real photographs, hotlinked from Unsplash's CDN (Unsplash License, credit given in the footer). */
export interface Photo {
  id: string; // images.unsplash.com path
  page: string; // unsplash.com photo page
  author: string;
  authorUrl: string;
  alt: string;
  place?: string;
}

export const PHOTOS = {
  totalStation: {
    id: 'photo-1766830110938-0ea8a6d78ecb',
    page: 'https://unsplash.com/photos/surveyor-using-a-total-station-in-a-grassy-field-OIZPlqDEbPM',
    author: 'Nazmul ahsan Meraz',
    authorUrl: 'https://unsplash.com/@meraz123',
    alt: 'A surveyor using a total station on a tripod in a grassy field'
  },
  siteWork: {
    id: 'photo-1770822662903-aa69f6aa9b03',
    page: 'https://unsplash.com/photos/man-in-orange-vest-uses-surveying-equipment-outdoors-l2_XkKXObm0',
    author: 'Agustín Pimentel',
    authorUrl: 'https://unsplash.com/@agustin_pimentel',
    alt: 'A surveyor in an orange safety vest working with surveying equipment on site',
    place: 'Santo Domingo'
  },
  bodija: {
    id: 'photo-1783260606348-bb2deaa215a3',
    page: 'https://unsplash.com/photos/aerial-view-of-a-city-with-many-buildings-and-roads-V5w1Gp67lg8',
    author: 'Tunde Buremo',
    authorUrl: 'https://unsplash.com/@tundeburemo',
    alt: 'Drone view of Bodija, Ibadan: houses, plots and roads',
    place: 'Bodija, Ibadan'
  }
} satisfies Record<string, Photo>;

const UTM = '?utm_source=sealedplan&utm_medium=referral';
export const photoCredit = (p: Photo) => ({ page: p.page + UTM, author: p.authorUrl + UTM });

export function photoSrc(p: Photo, w: number, ratio?: [number, number]): string {
  const crop = ratio ? `&h=${Math.round((w * ratio[1]) / ratio[0])}&fit=crop&crop=entropy` : '';
  return `https://images.unsplash.com/${p.id}?auto=format&q=70&w=${w}${crop}`;
}

export function photoImg(p: Photo, ratio: [number, number], sizes: string, eager = false): string {
  const widths = [640, 960, 1400];
  const srcset = widths.map((w) => `${photoSrc(p, w, ratio)} ${w}w`).join(', ');
  const h = Math.round((960 * ratio[1]) / ratio[0]);
  return `<img src="${photoSrc(p, 960, ratio)}" srcset="${srcset}" sizes="${sizes}" width="960" height="${h}" alt="${escapeHtml(p.alt)}"${
    eager ? ' fetchpriority="high"' : ' loading="lazy"'
  } decoding="async">`;
}

export interface Post {
  slug: string;
  title: string;
  description: string;
  answer: string; // one-paragraph direct answer shown at the top (answer engines quote this)
  problem: string; // the problem, in one line, for the landing page list
  date: string; // YYYY-MM-DD
  updated?: string;
  tags: string[];
  html: string;
  words: number;
  order: number;
}

/** Blog posts live in content/blog/*.md with a small "key: value" front matter block. */
export function loadPosts(dir: string): Post[] {
  const posts = readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const raw = readFileSync(join(dir, f), 'utf8');
      const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
      if (!m) throw new Error(`content/blog/${f}: missing front matter`);
      const meta: Record<string, string> = {};
      for (const line of m[1].split('\n')) {
        const i = line.indexOf(':');
        if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"(.*)"$/, '$1');
      }
      for (const k of ['title', 'description', 'answer', 'problem', 'date']) {
        if (!meta[k]) throw new Error(`content/blog/${f}: front matter needs "${k}"`);
      }
      const body = m[2];
      return {
        slug: meta.slug || f.replace(/\.md$/, ''),
        title: meta.title,
        description: meta.description,
        answer: meta.answer,
        problem: meta.problem,
        date: meta.date,
        updated: meta.updated,
        tags: (meta.tags || '').split(',').map((t) => t.trim()).filter(Boolean),
        html: marked.parse(body, { async: false }) as string,
        words: body.split(/\s+/).filter(Boolean).length,
        order: Number(meta.order || 99)
      };
    });
  return posts.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.order - b.order));
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** FAQ shown on the landing page and published as FAQPage JSON-LD. Keep answers short and factual. */
export const FAQ: { q: string; a: string }[] = [
  {
    q: 'What is SealedPlan?',
    a: 'SealedPlan is survey software for land surveyors in Nigeria. It reduces and adjusts field observations (traverse, levelling, tacheometry), lays out beacons and plots on the Minna datum, and prints Title Deed Plans. It runs in the browser, installs on phones and computers, and works offline. It is made by Nacham Tech.'
  },
  {
    q: 'Is SealedPlan free?',
    a: 'The Free plan costs nothing and includes the Field Calculator (quick traverse with Bowditch adjustment, back-computation, inverse, area, unit and angle conversion) and the CAD workspace. Pro costs ₦25,000 a month or ₦250,000 a year and adds the full studios and Title Deed Plan printing. Firm costs ₦75,000 a month or ₦750,000 a year for teams of up to 20.'
  },
  {
    q: 'Does it work without internet on site?',
    a: 'Yes. Install SealedPlan from the browser and it keeps working with no network. Your projects are saved on the device. Pro and Firm users can download a signed 30-day offline licence so the paid tools stay unlocked in the bush.'
  },
  {
    q: 'Does SealedPlan support the Minna datum?',
    a: 'Yes. Coordinates are handled on the Minna datum (Clarke 1880 ellipsoid) used on Nigerian cadastral plans, and the Pro plan converts between Minna and WGS84 (GPS) with the 3-parameter shift ΔX −92 m, ΔY −93 m, ΔZ +122 m.'
  },
  {
    q: 'How many plots are in an acre?',
    a: 'Using the common 60 ft × 120 ft plot (7,200 sq ft, about 669 m²), one acre (43,560 sq ft) is about 6.05 plots and one hectare is about 14.95 plots. SealedPlan shows areas in plots, acres, hectares and square metres, and you can change the plot size in settings.'
  },
  {
    q: 'Can SealedPlan print a Title Deed Plan for a C of O?',
    a: 'Yes, on the Pro and Firm plans. The Title Deed Plan studio lays out the parcel with bearings, distances, beacon numbers, a coordinate schedule, scale bar, grid crosses and title block, and places your own SURCON seal and signature. The plan is only valid once a registered surveyor checks, signs and seals it.'
  },
  {
    q: 'Where is my survey data stored?',
    a: 'Survey projects are stored on your own device. Your account, plan and team membership are stored in a database protected by row-level security. Payments go through Paystack; SealedPlan never sees your card details.'
  },
  {
    q: 'Can I bring in old SurvPack projects or AutoCAD drawings?',
    a: 'Yes. Pro and Firm import and export DXF drawings. The Firm plan batch-imports legacy SurvPack 3.0 project files (.SUR, .DAT, .PNT) into SealedPlan projects.'
  }
];
