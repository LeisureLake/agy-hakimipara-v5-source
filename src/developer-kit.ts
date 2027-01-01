import {readFile,writeFile} from 'node:fs/promises';
import {build,transform} from 'esbuild';
import {stripTypeScriptTypes} from 'node:module';
import {sdkVersion} from './core/v5/developer-check.js';

const root='resources/docs/guides/plugin-development/';
const guideFiles=['QUICKSTART.md','API.md','PERMISSIONS.md','AI-DEVELOPMENT-GUIDE.md','MIGRATION.md','SUBMIT.md'];
const templateFiles=['extension.json','index.ts','sdk.d.ts','README.md','LICENSE','tools.mjs','dev.mjs','examples.mjs','session-counter.mjs'];
const source=(name:string)=>readFile(name,'utf8').then(text=>text.replaceAll('\r\n','\n'));
async function directory(names:string[],prefix:string) {
  return Object.fromEntries(await Promise.all(names.map(async name=>[name,await source(prefix+name)] as const)));
}
export async function developerAssets(version:string) {
  const guides=await directory(guideFiles,root);
  guides['AUTHORING.md']=await source('resources/docs/guides/EXTENSION_AUTHORING.md');
  const sdk=await directory(templateFiles,root+'sdk/');
  sdk['index.mjs']=stripTypeScriptTypes(sdk['index.ts']!,{mode:'strip'});
  sdk['developer-check.mjs']=await source('dist/core/v5/developer-check.js');
  sdk['developer-zip.mjs']=await source('dist/core/v5/developer-zip.js');
  const manifest=JSON.parse(sdk['extension.json']!);
  if(manifest.api!==1||!sdk['index.mjs'].includes("id: '"+manifest.id+"'"))throw Error('插件开发示例不匹配');
  return {version,sdkVersion,guides,sdk};
}
export async function writeDeveloperView(input:string,out:string,version:string) {
  // Include only the built-in kit. The browser never executes files under inspection.
  // Shorten local bindings only. Keep downloadable SDK source and guide JSON byte-exact.
  const compact=async(code:string)=>(await transform(code,{
    target:'esnext',charset:'utf8',minifyIdentifiers:true,
  })).code;
  const ui=await source(input);
  const data=await developerAssets(version);
  const codec=data.sdk['developer-zip.mjs']!.replace(/^export /gm,'');
  if(input.endsWith('worker.js')){
    const rules=data.sdk['developer-check.mjs']!.replace(/^export /gm,'');
    await writeFile(out,await compact([codec,rules,ui].join('\n')));
  }else{
    const guide=(await source('dist/developer-guide.js')).replace(/^export /gm,'')
      .replace(/<(?=\/?script\b)/gi,'\\u003c');
    const json=JSON.stringify(data).replaceAll('<','\\u003c');
    // Keep only the ZIP writer in the view. TextEncoder and CRC tables are needed
    // for downloads, never during MCP bootstrap or a console reload.
    const writer=await build({
      stdin:{contents:"import {developerPack} from './dist/core/v5/developer-zip.js';export {developerPack};",resolveDir:process.cwd()},
      bundle:true,write:false,format:'esm',target:'esnext',charset:'utf8',
    });
    const code=writer.outputFiles[0]!.text;
    const footer=/export\s*\{\s*developerPack\s*\};?\s*$/;
    if(!footer.test(code))throw Error('ZIP writer entry missing');
    const pack='const developerPack = (files) => {\n'+code.replace(footer,'')+'\nreturn developerPack(files);\n};';
    await writeFile(out,["'use strict';",'{',await compact(pack),guide,'let kit; function getDeveloperKit(){return kit ??= '+json+';}',await compact(ui),'}'].join('\n'));
  }
}
