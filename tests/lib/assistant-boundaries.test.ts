import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import en from '@/messages/en.json';
import ru from '@/messages/ru.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import ar from '@/messages/ar.json';
import zh from '@/messages/zh.json';
import { CATEGORY_OPTIONS, PAYMENT_RAIL_OPTIONS, VALID_CATEGORIES, VALID_EVIDENCE, VALID_RAILS, SALE_CHANNELS, SALE_CHANNEL_OPTIONS, REPORT_DESTINATIONS, REPORT_DESTINATION_OPTIONS, ISO_COUNTRY_CODES, REPORT_LIMITS } from '@/lib/payment-report-fields';
import baseline from '@/tests/fixtures/assistant-intake-contract-8512d63.json';
it('preserves the existing accepted lists and limits from production 8512d63',()=>{
  expect({rails:VALID_RAILS,categories:VALID_CATEGORIES,evidence:VALID_EVIDENCE,channels:SALE_CHANNELS,destinations:REPORT_DESTINATIONS,countries:ISO_COUNTRY_CODES,limits:REPORT_LIMITS}).toEqual(baseline);
  expect(PAYMENT_RAIL_OPTIONS.map(o=>o.value)).toEqual(VALID_RAILS);expect(CATEGORY_OPTIONS.map(o=>o.value)).toEqual(VALID_CATEGORIES);expect(SALE_CHANNEL_OPTIONS.map(o=>o.value)).toEqual(SALE_CHANNELS);expect(REPORT_DESTINATION_OPTIONS.map(o=>o.value)).toEqual(REPORT_DESTINATIONS);
});
function leafKeys(v:Record<string,unknown>,prefix=''):string[]{return Object.entries(v).flatMap(([k,x])=>typeof x==='object'&&x!==null?leafKeys(x as Record<string,unknown>,prefix+k+'.'):[prefix+k]).sort();}
it('has the same nonempty translated keys in all six languages',()=>{const keys=leafKeys(en.assistant);for(const dict of [ru,es,fr,ar,zh]){expect(leafKeys(dict.assistant)).toEqual(keys);for(const key of ['launcher','welcome','intro','report','crypto','send','unknownAdvice'])expect(dict.assistant[key as keyof typeof dict.assistant]).not.toBe(en.assistant[key as keyof typeof en.assistant]);}});
it('has no server database, Node, AWS, secrets or assistant analytics in the browser import graph',()=>{
  const seen=new Set<string>();
  function scan(file:string){if(seen.has(file))return;seen.add(file);const text=fs.readFileSync(file,'utf8');
    expect(text,file).not.toMatch(/process\.env\.(?:AWS|STRIPE|MAILHUB)|(?:gtag|dataLayer|sendBeacon)\s*[.(]/);
    const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);
    for(const node of ast.statements){if(!ts.isImportDeclaration(node)||!ts.isStringLiteral(node.moduleSpecifier)||node.importClause?.isTypeOnly)continue;const spec=node.moduleSpecifier.text;
      expect(spec,file).not.toMatch(/^@aws-sdk\/|^(?:node:)?crypto$|non-crypto-scam-db|^@upstash\//);
      if(!spec.startsWith('@/')&&!spec.startsWith('.'))continue;const stem=spec.startsWith('@/')?path.resolve(spec.slice(2)):path.resolve(path.dirname(file),spec);const target=['.ts','.tsx','/index.ts','/index.tsx'].map(ext=>stem+ext).find(fs.existsSync);if(target)scan(target);
    }
  }
  for(const f of ['components/assistant/AssistantPanel.tsx','components/assistant/AssistantLauncher.tsx','lib/assistant/controller.ts'])scan(path.resolve(f));expect(seen.size).toBeGreaterThan(8);
});
