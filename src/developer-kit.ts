import {readFile,writeFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {sdkVersion} from './core/v5/developer-check.js';

const root='resources/docs/guides/plugin-development/';
const guideFiles=['QUICKSTART.md','API.md','PERMISSIONS.md','AI-DEVELOPMENT-GUIDE.md','MIGRATION.md','SUBMIT.md'];
const templateFiles=['extension.json','index.ts','sdk.d.ts','README.md','LICENSE','tools.mjs','dev.mjs','examples.mjs'];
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
  // Inline only allowlisted files into the lazy entry. No code from the inspected project runs here.
  const ui=await source(input);
  const data=await developerAssets(version);
  const codec=data.sdk['developer-zip.mjs']!.replace(/^export /gm,'');
  if(input.endsWith('worker.js')){
    const rules=data.sdk['developer-check.mjs']!.replace(/^export /gm,'');
    await writeFile(out,[codec,rules,ui].join('\n'));
  }else{
    const json=JSON.stringify(data).replaceAll('<','\\u003c');
    await writeFile(out,codec+'\nconst developerKit='+json+';\n'+ui);
  }
}
