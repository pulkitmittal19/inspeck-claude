# Inspeck comment service

Comments on a deployed site, kept per project: a Cloudflare Worker with one Durable Object per project
(free plan). `src/worker.ts` lists every call; `src/schema.ts` is what a browser may send.

```bash
npm install
npm run dev        # on this Mac, http://127.0.0.1:8787 (nothing leaves the machine)
npm test           # starts it locally and drives every call
npm run deploy     # puts it live (needs `npx wrangler login` once)
```

`public/live.js` is the widget, built from `widget/src/live` by `npm run build` at the repository root.

## Going live on api.inspeck.in

1. Move inspeck.in's DNS to Cloudflare (free): add the site, carry over the two records
   (A `inspeck.in` → 216.198.79.1 and CNAME `www` → the Vercel address, both "DNS only"), then change the
   nameservers at Hostinger.
2. `npx wrangler login`, then `npm run deploy`. The `routes` entry in `wrangler.jsonc` makes api.inspeck.in.
   Before the DNS move, remove it to get a `*.workers.dev` address instead.
3. `curl https://api.inspeck.in/v1/health` answers `{"ok":true,"contract":1}`.
