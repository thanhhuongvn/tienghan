import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

export default defineConfig({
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
