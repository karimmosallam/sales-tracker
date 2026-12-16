# vendor

`supabase-js-2.120.1.mjs` is `@supabase/supabase-js` 2.120.1 from npm, bundled into one ES module
(esbuild, `--format=esm --platform=browser --minify`), so the app starts offline with no CDN.

To update: `npm i @supabase/supabase-js@<version> esbuild`, bundle `export { createClient } from '@supabase/supabase-js'`
the same way, save as `supabase-js-<version>.mjs`, then change the file name in `js/store.js` (SUPABASE_LIB)
and `sw.js` (SHELL), and bump VERSION in `sw.js`.
