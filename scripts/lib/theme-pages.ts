import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ThemeAtlas } from '../../src/lib/themes.ts'

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export async function writeThemePages(out: string, directory: string, base: string, origin?: string) {
  if (origin) {
    const site = new URL(origin)
    if (site.protocol !== 'https:' || site.username || site.password || site.href !== site.origin + '/') {
      throw Error('SEEKSCAPE_PUBLIC_ORIGIN must be an HTTPS origin. Set the deployment path with --base.')
    }
  }
  const atlas: ThemeAtlas = JSON.parse(await readFile(join(directory, 'theme-atlas.json'), 'utf8'))
  const template = await readFile(join(out, 'index.html'), 'utf8')
  const absolute = (path: string) => origin ? new URL(base + path, origin).href : undefined
  const urls: string[] = []
  function page(title: string, description: string, path: string, body: string) {
    const url = absolute(path)
    const tags = ['<meta property="og:type" content="website">', '<meta name="twitter:card" content="summary">',
      '<meta property="og:site_name" content="寻境 Seekscape">',
      '<meta property="og:title" content="' + escape(title) + '">', '<meta property="og:description" content="' + escape(description) + '">']
    if (url) {
      urls.push(url)
      tags.push('<link rel="canonical" href="' + escape(url) + '">', '<meta property="og:url" content="' + escape(url) + '">',
        '<meta property="og:image" content="' + escape(absolute('share-mark.png')!) + '">',
        '<meta property="og:image:alt" content="寻境 Seekscape">')
    }
    return template.replace(/<title>[^<]*<\/title>/, () => '<title>' + escape(title) + '</title>')
      .replace(/<meta name="description" content="[^"]*"\s*\/?>/, () => '<meta name="description" content="' + escape(description) + '">')
      .replace('</head>', () => tags.join('\n    ') + '\n  </head>')
      .replace('<div id="root"></div>', () => '<div id="root"><main><h1>' + escape(title) + '</h1><p>' + escape(description) +
        '</p><noscript>' + body + '</noscript></main></div>')
  }
  const links = atlas.themes.map(theme => '<li><a href="' + base + 'themes/' + theme.id + '/">' + escape(theme.name.zh) + '</a></li>')
  const title = template.match(/<title>([^<]+)<\/title>/)![1]
  const description = template.match(/<meta name="description" content="([^"]+)"/)![1]
  await writeFile(join(out, 'index.html'), page(title, description, '', '<ul>' + links.join('') + '</ul>'))
  for (const theme of atlas.themes) {
    if (!/^[a-z0-9-]+$/.test(theme.id)) throw Error('Invalid theme ID')
    const path = 'themes/' + theme.id + '/'
    const members = theme.members.map(id => '<li><a href="' + base + '?place=' + encodeURIComponent(id) + '">' + escape(atlas.places[id].name_zh) + '</a></li>')
    await mkdir(join(out, path), { recursive: true })
    await writeFile(join(out, path, 'index.html'), page(theme.name.zh + ' · 寻境 Seekscape', theme.description.zh, path, '<ol>' + members.join('') + '</ol>'))
  }
  if (origin) {
    await writeFile(join(out, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      urls.map(url => '<url><loc>' + escape(url) + '</loc></url>').join('\n') + '</urlset>')
    await writeFile(join(out, 'robots.txt'), 'User-agent: *\nAllow: /\nSitemap: ' + absolute('sitemap.xml') + '\n')
  }
}
