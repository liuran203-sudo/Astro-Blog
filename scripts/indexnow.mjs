const site = 'https://astro.liuranblog.top';
const key = 'b97cc00cebfa4d87aba7ae5c3b6b8d21';
const keyLocation = `${site}/${key}.txt`;

const sitemapResponse = await fetch(`${site}/sitemap.xml`);
if (!sitemapResponse.ok) {
  throw new Error(`Unable to read sitemap: ${sitemapResponse.status}`);
}

const sitemap = await sitemapResponse.text();
const urlList = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) =>
  match[1].replaceAll('&amp;', '&'),
);

if (urlList.length === 0) {
  throw new Error('No URLs found in sitemap');
}

const response = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({
    host: new URL(site).host,
    key,
    keyLocation,
    urlList,
  }),
});

console.log(`IndexNow: ${response.status} ${response.statusText} (${urlList.length} URLs)`);
if (!response.ok) {
  console.error(await response.text());
  process.exitCode = 1;
}
