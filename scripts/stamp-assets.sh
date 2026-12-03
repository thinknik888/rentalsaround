#!/bin/sh
# Updates the ?v= tag on site.css and app.js in every page, so browsers
# load the new version instead of an old saved copy. Run after editing either file.
cd "$(dirname "$0")/.." || exit 1
css=$(md5 -q assets/site.css 2>/dev/null || md5sum assets/site.css | cut -d' ' -f1); css=$(echo "$css" | cut -c1-8)
js=$(md5 -q assets/app.js 2>/dev/null || md5sum assets/app.js | cut -d' ' -f1); js=$(echo "$js" | cut -c1-8)
for f in *.html; do
  sed -i.bak -E "s#assets/site\.css(\?v=[0-9a-f]+)?\"#assets/site.css?v=$css\"#g; s#assets/app\.js(\?v=[0-9a-f]+)?\"#assets/app.js?v=$js\"#g" "$f" && rm -f "$f.bak"
done
echo "site.css -> $css   app.js -> $js"
