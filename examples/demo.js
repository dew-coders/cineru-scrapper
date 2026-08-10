'use strict';

const { cineru } = require('../index');

async function main() {
  console.log('=== 1. Search "avatar" ===');
  const res = await cineru.search('avatar', { limit: 5 });
  console.log(JSON.stringify(res, null, 2));

  if (res.results.length > 0) {
    const first = res.results[0];
    console.log('\n=== 2. Details for', first.id, '===');
    const details = await cineru.getDetails(first.id);
    console.log(JSON.stringify(details, null, 2));

    console.log('\n=== 3. Download link ===');
    const dl = await cineru.getDownloadLink(first.id);
    console.log(JSON.stringify(dl, null, 2));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
