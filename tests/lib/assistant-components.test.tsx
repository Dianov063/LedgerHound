import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import ar from '@/messages/ar.json';
import { AssistantController } from '@/lib/assistant/controller';
import { Conversation } from '@/components/assistant/AssistantPanel';
import PaymentSafetyPage from '@/app/[locale]/payment-safety/page';
import { buildPaymentReportDraft, REPORT_DRAFT_STORAGE_KEY } from '@/lib/payment-report-draft';
import AssistantLauncher, { assistantExcluded } from '@/components/assistant/AssistantLauncher';
import { questions } from '@/lib/assistant/script';
let path='/payment-safety';
vi.mock('next/navigation',()=>({usePathname:()=>path}));
vi.mock('next/dynamic',()=>({default:()=>()=> <div>Lazy assistant</div>}));
vi.mock('@/components/Navbar',()=>({default:()=>null}));
vi.mock('@/components/Footer',()=>({default:()=>null}));
vi.mock('@/components/TurnstileWidget',()=>({default:({onToken}:{onToken:(t:string)=>void})=><button onClick={()=>onToken('MOCK_USER_SOLVED')}>Mock security check</button>}));
beforeEach(()=>{path='/payment-safety';sessionStorage.clear();localStorage.clear();Element.prototype.scrollIntoView=vi.fn();vi.stubGlobal('fetch',vi.fn(async()=>new Response('{}')));});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
function wrapper(child:React.ReactNode,locale='en'){return <NextIntlClientProvider locale={locale} messages={locale==='ar'?ar:en}>{child}</NextIntlClientProvider>;}
function controller(){const c=new AssistantController({fetch:fetch,now:Date.now,session:sessionStorage,drafts:localStorage});c.hydrate();return c;}
describe('assistant UI',()=>{
  it.each(['/admin','/admin/reports','/ru/admin/payment-safety','/assistant','/ar/assistant'])('excludes launcher on %s',p=>expect(assistantExcluded(p)).toBe(true));
  it.each(['/','/ru/payment-safety','/report','/scam-database/report','/administrator'])('keeps launcher on public %s',p=>expect(assistantExcluded(p)).toBe(false));
  it('loads only after open, closes with Escape and returns focus to the launcher',async()=>{
    render(wrapper(<AssistantLauncher/>));expect(screen.queryByText('Lazy assistant')).toBeNull();const launcher=screen.getByRole('button',{name:'Check or report'});fireEvent.click(launcher);
    expect(screen.getByRole('dialog')).toBeInTheDocument();await waitFor(()=>expect(screen.getByLabelText('Close assistant')).toHaveFocus());fireEvent.keyDown(screen.getByRole('dialog'),{key:'Escape'});
    expect(screen.queryByRole('dialog')).toBeNull();expect(launcher).toHaveFocus();expect(document.body.style.overflow).toBe('');
  });
  it('keeps keyboard focus inside the dialog',()=>{
    const original=HTMLElement.prototype.getClientRects;HTMLElement.prototype.getClientRects=()=>[{}] as unknown as DOMRectList;
    try{render(wrapper(<AssistantLauncher/>));fireEvent.click(screen.getByRole('button',{name:'Check or report'}));const close=screen.getByLabelText('Close assistant');close.focus();fireEvent.keyDown(close,{key:'Tab',shiftKey:true});expect(close).toHaveFocus();}
    finally{HTMLElement.prototype.getClientRects=original;}
  });
  it('supports RTL and only mounts the security widget on final report review',()=>{
    const c=controller();render(wrapper(<Conversation controller={c}/>,'ar'));expect(screen.getByRole('region')).toHaveAttribute('dir','rtl');expect(screen.queryByText('Mock security check')).toBeNull();
  });
  it('search flow defaults to all methods/countries and validation focuses the question',async()=>{
    const c=controller();render(wrapper(<Conversation controller={c}/>));fireEvent.click(screen.getByRole('button',{name:'Check a payment recipient'}));
    expect(screen.getByRole('combobox')).toHaveValue('all');expect(screen.getByRole('combobox')).toHaveFocus();fireEvent.click(screen.getByRole('button',{name:'Continue'}));expect(screen.getByRole('combobox')).toHaveValue('all');fireEvent.click(screen.getByRole('button',{name:'Continue'}));fireEvent.change(screen.getByRole('textbox'),{target:{value:'2125550199'}});fireEvent.click(screen.getByRole('button',{name:'Continue'}));expect(screen.getByRole('alert')).toHaveTextContent('Select a country');expect(screen.queryByText('Mock security check')).toBeNull();
  });
  it('real form restores every handed-off value, including full Unicode description, amount and date',async()=>{
    const fields={country:'US',rail:'paypal',category:'fake_service',saleChannel:'direct_website',itemOrService:'Тестовая услуга',description:'Ж'.repeat(5000),reporterEmail:'owner@example.invalid',paymentIdentifier:'seller@example.invalid',amount:'123.45',currency:'EUR',incidentDate:'2026-11-20'};
    localStorage.setItem(REPORT_DRAFT_STORAGE_KEY,JSON.stringify(buildPaymentReportDraft(fields,new Date().toISOString())));window.history.replaceState({},'','/payment-safety?mode=report');
    const {container}=render(wrapper(<PaymentSafetyPage/>));const restore=await screen.findByRole('button',{name:'Continue draft'});fireEvent.click(restore);
    for(const [name,value]of Object.entries(fields)){const el=container.querySelector(`[name="${name}"]`) as HTMLInputElement|null;expect(el,name).not.toBeNull();expect(el!.value,name).toBe(value);}
    expect(JSON.parse(localStorage.getItem(REPORT_DRAFT_STORAGE_KEY)!).fields).toMatchObject(fields);
  });
  it.each([['currency','EUR'],['incidentDate','2026-11-20'],['amount','123.45']])('submits the actual native %s input, without a stale React closure', (key,value)=>{
    const c=controller(), values:Record<string,string>={country:'US',rail:'paypal',paymentIdentifier:'seller@example.invalid',category:'fake_service',saleChannel:'direct_website',itemOrService:'Fictional service',amount:'',currency:'USD',incidentDate:'',description:'A fictitious service was promised but was not delivered. The seller stopped responding after the payment was sent.',reporterEmail:'owner@example.invalid'};
    c.dispatch({type:'start',mode:'report'});while(c.getSnapshot().state.phase==='answer'){const s=c.getSnapshot().state;c.dispatch({type:'answer',value:values[questions(s)[s.step]]});}c.dispatch({type:'edit',key});
    const {container}=render(wrapper(<Conversation controller={c}/>));const input=container.querySelector('#assistant-answer') as HTMLInputElement;
    // Mirrors native date-picker/autofill delivery where the DOM value is available before React handles change.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
    fireEvent.click(screen.getByRole('button',{name:'Continue'}));expect(c.getSnapshot().state.fields[key]).toBe(value);expect(c.getSnapshot().state.phase).toBe('review');
  });
  it('does not create a form for global GA enhanced measurement; Enter works without submitting a textarea',()=>{
    const c=controller(),{container}=render(wrapper(<Conversation controller={c}/>));fireEvent.click(screen.getByRole('button',{name:'Check a crypto address'}));
    expect(container.querySelector('form')).toBeNull();const input=screen.getByRole('textbox');fireEvent.change(input,{target:{value:'0x'+'1'.repeat(40)}});fireEvent.keyDown(input,{key:'Enter'});expect(c.getSnapshot().state.phase).toBe('review');
  });
});
