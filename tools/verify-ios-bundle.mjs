#!/usr/bin/env node
// Fail the native build preparation if a referenced app asset is missing or
// Capacitor's copied bundle is stale. Does not modify practice data or settings.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT=dirname(dirname(fileURLToPath(import.meta.url)));
const CIRCLE_FILES=['lib/practice-circle.js','lib/practice-circle-ui.js'];
export function requiredWebFiles(html) {
  const refs=new Set(['index.html',...CIRCLE_FILES]);
  for(const match of html.matchAll(/<(script|link)\b[^>]*>/gi)){
    const attr=match[1].toLowerCase()==='script'?'src':'href';
    const ref=match[0].match(new RegExp('\\b'+attr+'\\s*=\\s*["\']([^"\']+)["\']','i'))?.[1];
    if(!ref || /^(?:[a-z]+:|\/\/|#)/i.test(ref)) continue;
    const path=ref.split(/[?#]/,1)[0];
    if(!path || isAbsolute(path) || path.split('/').includes('..')) throw Error('Unsupported local asset path: '+ref);
    refs.add(path);
  }
  return [...refs];
}
export function verifyBundle(bundleDir, sourceDir=ROOT){
  const srcHtml=readFileSync(join(sourceDir,'index.html'),'utf8');
  if(!srcHtml.includes('id="practiceCircle"') || CIRCLE_FILES.some(file=>!srcHtml.includes(file))) {
    throw Error('Practice Circle entry point or script references are missing from the source.');
  }
  const files=requiredWebFiles(srcHtml);
  const failures=[];
  for(const file of files){
    const actual=resolve(bundleDir,file),expected=resolve(sourceDir,file);
    const rel=relative(resolve(bundleDir),actual);
    if(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel)){failures.push(file+' (outside bundle)');continue}
    if(!existsSync(actual)||!statSync(actual).isFile()){failures.push(file+' (missing)');continue}
    if(!existsSync(expected)||!statSync(expected).isFile()){failures.push(file+' (missing in source)');continue}
    if(!readFileSync(actual).equals(readFileSync(expected))) failures.push(file+' (stale)');
  }
  if(failures.length)throw Error('Native web bundle validation failed:\n'+failures.map(x=>' - '+x).join('\n'));
  return files.length;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const bundle=process.argv[2]?resolve(process.argv[2]):join(ROOT,'www');
    console.log('Verified '+verifyBundle(bundle)+' local assets in '+bundle);
  }catch(error){console.error(error.message);process.exitCode=1}
}
