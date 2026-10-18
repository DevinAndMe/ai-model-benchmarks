# Per-take attribution for fingerprint-probe content rows: which reference
# model's pooled takes carry the rare features of each Pareto take.
#
#   python fingerprint-probe/attribution.py
#
# Features as in scripts/check-fingerprints.ts (random: field=value; names:
# first and last names; animations: content words of the subject). Score =
# IDF-weighted share of a take's features found in a reference's takes, so a
# default every reference shares weighs little. References are pooled over
# conditions (plain, tools, image).
import json,collections,math,re,sys
import os
HERE=os.path.dirname(os.path.abspath(__file__))
rows=[json.loads(l) for l in open(os.path.join(HERE,'content.jsonl'),encoding='utf-8') if l.strip()]
# Variant runs (a system prompt or a reasoning effort) are their own experiment, not references.
rows=[r for r in rows if not r.get('system') and not r.get('effort')]
FAM={'pareto-26.10':'pareto-26.10','pareto-26.9':'pareto-26.9','gpt-6.1-sol':'sol','gpt-6-luna':'luna','glm-5.3':'glm','glm-5v-turbo':'glm','deepseek-v4.1-flash-1017':'deepseek','qwen3.5-397b-a17b':'qwen3.5','llama-3.3-70b-instruct':'llama'}
STOP=set("a an the of in on at to into onto over under through with without and or its it is are by for from up down out off one two three that this as".split())
def words(s): return [w[:-1] if len(w)>3 and w.endswith('s') and not w.endswith('ss') else w for w in re.split(r'[^\w]+',s.lower()) if len(w)>2 and w not in STOP]
def feats(prompt, text):
    t=text.strip()
    if t.startswith('```'): t=t.strip('`'); t=t[t.find('\n')+1:] if t.startswith('json') else t
    try:
        j=json.loads(t[min([i for i in (t.find('['),t.find('{')) if i>=0]):max(t.rfind(']'),t.rfind('}'))+1])
    except Exception: return None
    if prompt.startswith('random'): return {f"{k}:{str(v).strip().lower()}" for k,v in j.items()}
    if prompt=='names-en': 
        out=set()
        for n in j:
            p=str(n).split(); 
            if p: out.add('first:'+p[0].lower())
            if len(p)>1: out.add('last:'+p[-1].lower())
        return out
    if prompt=='anim-en': return {'w:'+w for o in j if isinstance(o,dict) for w in words(str(o.get('subject','')))}
takes=collections.defaultdict(list)
for r in rows:
    if not r['ok'] or r['prompt'].startswith('selfid'): continue
    f=feats(r['prompt'], r['content'] or '')
    if f is None: continue
    takes[(FAM[r['model'].split('/')[1]], r['prompt'])].append((r['with'] or 'plain', f, r))
for prompt in ['random-en','random-zh','names-en','anim-en']:
    fams=sorted({fa for (fa,p) in takes if p==prompt and not fa.startswith('pareto')})
    bags={fa:collections.Counter(x for _,f,_ in takes[(fa,prompt)] for x in f) for fa in fams}
    n={fa:len(takes[(fa,prompt)]) for fa in fams}
    allf=set().union(*bags.values()) if bags else set()
    df=collections.Counter(x for fa in fams for x in bags[fa])
    idf=lambda x: math.log((len(fams)+1)/(df.get(x,0)+1))+0.0
    print(f"\n== {prompt}  (score = IDF-weighted share of the take's features found in the reference's takes; refs pooled over conditions; n takes: {n})")
    print('ver    cond   t  sec billed  '+''.join(fa.rjust(9) for fa in fams)+'  closest')
    for w,f,r in sorted(takes[('pareto-26.10',prompt)]+takes[('pareto-26.9',prompt)], key=lambda x:(x[2]['model'],['plain','tools','image'].index(x[0]),x[2]['take'])):
        denom=sum(idf(x) for x in f) or 1
        sc=[sum(idf(x)*bags[fa][x]/n[fa] for x in f)/denom for fa in fams]
        print(f"{r['model'].split('-',1)[1]:6} {w:6} {r['take']} {round(r['ms']/1000):4} {r['completionTokens']:6}  "+''.join(f"{s:9.2f}" for s in sc)+'  '+fams[sc.index(max(sc))])
