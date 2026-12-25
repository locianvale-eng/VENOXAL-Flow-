// node scripts/dev/pictures.mjs out cols  file=label ...  : any pictures on one labelled sheet
import fs from 'node:fs'; import { chromium } from 'playwright-core'; import { sheetOf } from '../lib/sheet.mjs';
const [out,cols,...a]=process.argv.slice(2); const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']}); await sheetOf(b,out,a.map(x=>{const [f,...l]=x.split('=');return{png:fs.readFileSync(f),label:l.join('=')}}),{cols:+cols}); await b.close();
