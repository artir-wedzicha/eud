import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const TYPES: Record<string, string> = { '.js': 'text/javascript', '.map': 'application/json', '.css': 'text/css', '.ico': 'image/x-icon' }

// dev only: serve the repo's embeds/ (the "Local (dev)" bundles) at /embeds, as Pages does next to /newgenerator/
const serveEmbeds = () => ({
  name: 'serve-embeds',
  configureServer(server: { middlewares: { use: (path: string, fn: (req: any, res: any, next: () => void) => void) => void } }) {
    server.middlewares.use('/embeds', (req, res, next) => {
      const file = join(__dirname, '../embeds', decodeURIComponent(req.url.split('?')[0]))
      if (!file.startsWith(join(__dirname, '../embeds')) || !existsSync(file) || !statSync(file).isFile()) return next()
      res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream')
      createReadStream(file).pipe(res)
    })
  },
})

export default defineConfig({ base: './', plugins: [react(), serveEmbeds()] })
