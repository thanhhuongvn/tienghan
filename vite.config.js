import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

// HUONGIU: use the same cherry-blossom favicon in every Vite HTML entry.
// Inline SVG is the existing homepage emoji, so it also works if /favicon.ico
// is missing or a browser has cached Netlify's previous default favicon.
const huongiuFaviconSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">🌸</text></svg>'
const huongiuFaviconTag = '<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,' + encodeURIComponent(huongiuFaviconSvg) + '">'

function huongiuFavicon() {
  return {
    name: 'huongiu-favicon-all-pages',
    transformIndexHtml(html) {
      // Replace any existing icon (not stylesheets, preload or app icons).
      const withoutOldIcon = html.replace(/<link\b[^>]*>/gi, tag => {
        const rel = tag.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
        const value = (rel?.[1] ?? rel?.[2] ?? rel?.[3] ?? '').toLowerCase()
        return value.split(/\s+/).includes('icon') ? '' : tag
      })
      if (/<\/head\s*>/i.test(withoutOldIcon)) {
        return withoutOldIcon.replace(/<\/head\s*>/i, '  ' + huongiuFaviconTag + '\n</head>')
      }
      // Hanja uses an implicit HTML head, with a title but no closing head.
      if (/<\/title\s*>/i.test(withoutOldIcon)) {
        return withoutOldIcon.replace(/<\/title\s*>/i, match => match + '\n' + huongiuFaviconTag)
      }
      return withoutOldIcon.replace(/<html\b[^>]*>/i, match => match + '\n' + huongiuFaviconTag)
    }
  }
}

export default defineConfig({
  plugins: [huongiuFavicon()],
  server: {
    proxy: {
      '^/exam-backend/functions/v1/(topik-auth|topik-exam|topik-hanja)(?:[?].*)?$': {
        target: 'https://kddglbxpgeggbisnyiok.supabase.co',
        changeOrigin: true,
        rewrite: path => path.replace(/^\/exam-backend/, ''),
        headers: {
          Origin: 'https://onthitopik.netlify.app'
        },
        configure(proxy) {
          proxy.on('proxyReq', proxyReq => {
            proxyReq.removeHeader('cookie')
            proxyReq.removeHeader('authorization')
          })
        }
      }
    }
  },
  build: {
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        admin: fileURLToPath(new URL('./admin.html', import.meta.url)),
        exam: fileURLToPath(new URL('./exam.html', import.meta.url)),
        writing: fileURLToPath(new URL('./writing.html', import.meta.url)),
        w52: fileURLToPath(new URL('./w52.html', import.meta.url)),
        w54: fileURLToPath(new URL('./w54.html', import.meta.url)),
        hanja: fileURLToPath(new URL('./hanja.html', import.meta.url)),
        listening: fileURLToPath(new URL('./listening.html', import.meta.url))
      }
    }
  }
})
