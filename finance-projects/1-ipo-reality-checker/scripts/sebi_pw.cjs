const { chromium } = require('playwright'); const fs=require('fs');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  const smid = process.argv[2]||'12', pages=+process.argv[3]||8;
  await p.goto(`https://www.sebi.gov.in/sebiweb/home/HomeAction.do?doListing=yes&sid=3&ssid=15&smid=${smid}`, { waitUntil: 'networkidle', timeout: 60000 });
  const all=[];
  for (let i=0;i<pages;i++){
    const rows = await p.$$eval('#sample_1 tbody tr, table tr', trs => trs.map(tr=>{const td=tr.querySelectorAll('td'); const a=tr.querySelector('a[href*="filings"]'); return td.length>=2&&a?{date:td[0].innerText.trim(),title:a.getAttribute('title')||a.innerText.trim(),url:a.href}:null}).filter(Boolean));
    all.push(...rows); console.error('page',i+1,rows.length, rows[0]&&rows[0].date);
    const next = await p.$(`a[href*="searchFormNewsList('n', '${i+1}')"]`);
    if(!next) break;
    await Promise.all([p.waitForResponse(r=>r.url().includes('getnewslistinfo'),{timeout:30000}), next.click()]);
    await p.waitForTimeout(1500);
  }
  const seen=new Set(); const uniq=all.filter(x=>!seen.has(x.url)&&seen.add(x.url));
  fs.writeFileSync(`sebi_${smid}.json`, JSON.stringify(uniq,null,1)); console.error('total',uniq.length);
  await b.close();
})();
