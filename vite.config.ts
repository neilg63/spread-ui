import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vue from '@vitejs/plugin-vue'
import { defineConfig, loadEnv, type HtmlTagDescriptor, type Plugin } from 'vite'

/**
 * A PNG file's width and height, read from its header, so that the tags stay right when
 * the image is replaced. Empty when the file is missing or is not a PNG.
 */
function pngSize(path: string): { width?: string; height?: string } {
  try {
    const header = readFileSync(path).subarray(0, 24)
    if (header.toString('latin1', 1, 4) !== 'PNG') return {}
    return { width: String(header.readUInt32BE(16)), height: String(header.readUInt32BE(20)) }
  } catch {
    return {}
  }
}

/**
 * Adds to index.html the tags that need the site's own address: the canonical link,
 * og:url, the preview image (public/preview.png) and the structured data search engines read. The address comes from
 * VITE_SITE_URL; without it none of them is added, since a wrong address is worse
 * than none.
 */
function siteAddress(mode: string): Plugin {
  return {
    name: 'spread-ui-site-address',
    transformIndexHtml(html) {
      const site = (loadEnv(mode, process.cwd(), 'VITE_').VITE_SITE_URL ?? '').trim().replace(/\/+$/, '')
      if (!/^https?:\/\//.test(site)) return []
      const home = `${site}/`
      // public/preview.png: a screenshot of the converter, shown when a link to the site is shared
      const preview = {
        url: `${site}/preview.png`,
        ...pngSize(resolve(process.cwd(), 'public/preview.png')),
        alt: 'Spread UI showing an Excel workbook as a table of typed columns, with the JSON its rows become and a button to publish them as an API endpoint',
      }
      const about = {
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name: 'Spread UI',
        url: home,
        image: preview.url,
        screenshot: preview.url,
        description: 'Get data out of Excel and OpenDocument spreadsheets and into web-friendly JSON without a round trip through CSV: upload the workbook, shape the output, publish the rows as a queryable endpoint.',
        applicationCategory: 'DeveloperApplication',
        operatingSystem: 'Any',
        browserRequirements: 'Requires JavaScript',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'GBP' },
        featureList: [
          'Reads xlsx, xlsm, xlsb, xls, ods, csv and tsv files',
          'Loads public Google Sheets, Office 365, Nextcloud and Dropbox links',
          'Renames and casts columns',
          'Groups columns into nested JSON',
          'Publishes rows as a JSON endpoint with filtering, sorting, search and paging',
        ],
      }
      const tags: HtmlTagDescriptor[] = [
        { tag: 'link', attrs: { rel: 'canonical', href: home }, injectTo: 'head' },
        { tag: 'meta', attrs: { property: 'og:url', content: home }, injectTo: 'head' },
        { tag: 'meta', attrs: { property: 'og:image', content: preview.url }, injectTo: 'head' },
        { tag: 'meta', attrs: { property: 'og:image:type', content: 'image/png' }, injectTo: 'head' },
        ...(preview.width && preview.height
          ? ([
              { tag: 'meta', attrs: { property: 'og:image:width', content: preview.width }, injectTo: 'head' },
              { tag: 'meta', attrs: { property: 'og:image:height', content: preview.height }, injectTo: 'head' },
            ] as HtmlTagDescriptor[])
          : []),
        { tag: 'meta', attrs: { property: 'og:image:alt', content: preview.alt }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'twitter:image', content: preview.url }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'twitter:image:alt', content: preview.alt }, injectTo: 'head' },
        { tag: 'script', attrs: { type: 'application/ld+json' }, children: JSON.stringify(about), injectTo: 'head' },
      ]
      // with an image to show, the large card in place of the small one index.html asks for
      return { html: html.replace('<meta name="twitter:card" content="summary" />', '<meta name="twitter:card" content="summary_large_image" />'), tags }
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [vue(), siteAddress(mode)],
  // 5173 is the Vite default, which a sibling project's dev server may already hold.
  server: { port: 5175 },
}))
