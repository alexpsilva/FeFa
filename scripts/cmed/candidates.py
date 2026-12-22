# Builds candidate catalog entries (generic name + strength + form) and their brand names from the
# CMED PMC list exported by export_pmc.py. Usage: candidates.py pmc.tsv candidates.tsv
import csv, sys, collections, re, unicodedata

def norm(s):
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return re.sub(r'\s+', ' ', s.lower()).strip()

FORMS = [  # (CMED form, display, class)
 ('COM REV LIB PROL 24 H','comprimido revestido de liberação prolongada','solid-prol'),
 ('COM REV LIB PROL','comprimido revestido de liberação prolongada','solid-prol'),
 ('COM LIB PROL','comprimido de liberação prolongada','solid-prol'),
 ('COM REV LIB RETARD','comprimido revestido de liberação retardada','solid-ret'),
 ('COM REV LIB MOD','comprimido de liberação modificada','solid-prol'),
 ('COM LIB MOD','comprimido de liberação modificada','solid-prol'),
 ('COM REV LIB CONT','comprimido revestido de liberação controlada','solid-prol'),
 ('COM ORODISP','comprimido orodispersível','solid-odt'),
 ('COM SUBL','comprimido sublingual','solid-subl'), ('COM SUB','comprimido sublingual','solid-subl'), ('COM SUB-LING','comprimido sublingual','solid-subl'),
 ('COM MAST','comprimido mastigável','solid'), ('COM EFEV','comprimido efervescente','solid-efev'),
 ('COM REV','comprimido revestido','solid'), ('COMP REV','comprimido revestido','solid'), ('COM','comprimido','solid'),
 ('CAP DURA LIB RETARD','cápsula de liberação retardada','solid-ret'),
 ('CAP DURA LIB PROL','cápsula de liberação prolongada','solid-prol'),
 ('CAP DURA LIB MOD','cápsula de liberação modificada','solid-prol'),
 ('CAP GEL DURA','cápsula','solid'), ('CAP DURA','cápsula','solid'),
 ('CAP GEL MOLE','cápsula mole','solid'), ('CAP MOLE','cápsula mole','solid'),
 ('XPE','xarope','oral-liq'), ('ELX','elixir','oral-liq'),
 ('SOL GOT OR','solução oral (gotas)','oral-drops'), ('SUS GOT OR','suspensão oral (gotas)','oral-drops'),
 ('SOL OR','solução oral','oral-liq'), ('SOL ORAL','solução oral','oral-liq'),
 ('PO SUS OR','pó para suspensão oral','oral-liq'), ('PÓ SUS OR','pó para suspensão oral','oral-liq'),
 ('SUS OR','suspensão oral','oral-liq'),
 ('GRAN SOL OR','granulado para solução oral','oral-liq'), ('GRAN SUS OR','granulado para suspensão oral','oral-liq'),
 ('PO SOL OR','pó para solução oral','oral-liq'),
 ('CREM DERM','creme','topic-crem'), ('CREM VAG','creme vaginal','vag'), ('GEL VAG','gel vaginal','vag'),
 ('POM DERM','pomada','topic-pom'), ('POM OFT','pomada oftálmica','oft-pom'),
 ('GEL DERM','gel','topic-gel'), ('GEL TOP','gel','topic-gel'), ('GEL','gel','topic-gel'),
 ('SOL GOT OFT','colírio','oft'), ('SOL OFT','colírio','oft'), ('SUS OFT','colírio (suspensão)','oft'),
 ('SUS SPR NAS','spray nasal','nasal'), ('SUS AQUOSA NAS','spray nasal','nasal'), ('SOL SPR NAS','spray nasal','nasal'),
 ('SOL NAS','solução nasal','nasal'),
 ('SOL SPR CAPI','solução capilar (spray)','topic-sol'), ('SOL CAPI','solução capilar','topic-sol'),
 ('SOL TOP','solução tópica','topic-sol'), ('LOC','loção','topic-sol'),
 ('SHAMP','xampu','topic-sh'), ('XAMP','xampu','topic-sh'),
 ('SOL AER','aerossol oral','inhal'), ('SUS AER','aerossol oral','inhal'),
 ('SOL INAL','solução para inalação','inhal-neb'),
 ('CAP DURA INAL OR','cápsula para inalação','inhal-cap'), ('CAP GEL DURA PO INAL','cápsula para inalação','inhal-cap'),
 ('ADES TRANSD','adesivo transdérmico','patch'),
 ('SUP RET','supositório','rectal'),
]
PACK = r'(CT|CX|FR|FA|BL|ENV|BG|TB|AMP|SER|EMB|DISP|STR|BS|POTE|BD|CJ|ESTJ|FLAC|CART|KIT|24 H|X \d)\b|\+'
FORM_RE = sorted(FORMS, key=lambda f: -len(f[0]))
UNITS = {'MG':'mg','MCG':'mcg','G':'g','UI':'UI','ML':'mL','%':'%'}
STRENGTH = re.compile(r'^\s*([\d.]+(?:,\d+)?)\s*(MG|MCG|G|UI|%)(?:\s*/\s*(ML|G|DOSE|GOTA|JATO|ACION|5 ?ML))?\s+')

def fmt_num(n):
    n = n.replace('.', '') if re.fullmatch(r'\d{1,3}(\.\d{3})+(,\d+)?', n) else n
    if ',' in n:
        a, b = n.split(','); b = b.rstrip('0')
        return a if not b else f'{a},{b}'
    return n

def parse(apres):
    a = re.sub(r'\s+', ' ', apres).strip()
    m = STRENGTH.match(a)
    if not m: return None
    num, unit, per = m.groups()
    num = fmt_num(num)
    if unit == 'MG' and re.fullmatch(r'\d+', num) and int(num) >= 1000 and int(num) % 1000 == 0:
        num, unit = str(int(num) // 1000), 'G'
    s = f'{num} {UNITS[unit]}' if unit != '%' else f'{num}%'
    if per:
        per = {'ML':'mL','G':'g','DOSE':'dose','GOTA':'gota','JATO':'jato','ACION':'dose','5ML':'5 mL'}.get(per.replace(' ',''), per.lower())
        s += f'/{per}'
    rest = a[m.end():]
    for code, disp, cls in FORM_RE:
        if rest == code or (rest.startswith(code + ' ') and re.match(PACK, rest[len(code)+1:])):
            return s, disp, cls
    return None

HYDR = r'\b(MONO-?IDRATAD[OA]|MONOIDRATAD[OA]|DI-?HIDRATAD[OA]|TRI-?HIDRATAD[OA]|TRIHIDRATAD[OA]|HEMI-?HIDRATAD[OA]|SESQUI-?HIDRATAD[OA]|HEMIPENTAIDRATAD[OA]|HEPTAIDRATAD[OA]|PENTAIDRATAD[OA]|HEXAIDRATAD[OA]|ANIDR[OA])\b'
SALTS = ['CLORIDRATO DE','DICLORIDRATO DE','OXALATO DE','MALEATO ÁCIDO DE','MALEATO DE','BESILATO DE','HEMIFUMARATO DE',
         'FUMARATO DE','HEMITARTARATO DE','TARTARATO DE','BROMIDRATO DE','MESILATO DE','BISSULFATO DE','CITRATO DE',
         'FOSFATO SÓDICO DE','FOSFATO DISSÓDICO DE','FOSFATO DE','SULFATO DE','ACETATO DE','DIPROPIONATO DE','PROPIONATO DE',
         'FUROATO DE','VALERATO DE','SUCCINATO DE','ESILATO DE','NITRATO DE','BROMETO DE','DIFOSFATO DE','MALATO DE']
KEEP_SALT = {'SUCCINATO DE METOPROLOL':'Metoprolol (succinato)','TARTARATO DE METOPROLOL':'Metoprolol (tartarato)',
             'SULFATO FERROSO':'Sulfato ferroso','MONONITRATO DE ISOSSORBIDA':'Isossorbida (mononitrato)',
             'DINITRATO DE ISOSSORBIDA':'Isossorbida (dinitrato)','ACETATO DE MEDROXIPROGESTERONA':'Medroxiprogesterona (acetato)',
             'BROMETO DE IPRATRÓPIO':'Ipratrópio (brometo)','BUTILBROMETO DE ESCOPOLAMINA':'Escopolamina (butilbrometo)',
             'SULFATO DE ZINCO':'Sulfato de zinco','SULFATO DE MAGNÉSIO':'Sulfato de magnésio','CARBONATO DE CÁLCIO':'Carbonato de cálcio',
             'CARBONATO DE LÍTIO':'Carbonato de lítio','CLORETO DE SÓDIO':'Cloreto de sódio','CLORETO DE POTÁSSIO':'Cloreto de potássio',
             'ALENDRONATO DE SÓDIO':'Alendronato de sódio','VALPROATO DE SÓDIO':'Valproato de sódio','DIVALPROATO DE SÓDIO':'Divalproato de sódio',
             'PICOSSULFATO DE SÓDIO':'Picossulfato de sódio','RISEDRONATO SÓDICO':'Risedronato sódico','IBANDRONATO DE SÓDIO':'Ibandronato de sódio',
             'MONTELUCASTE DE SÓDIO':'Montelucaste de sódio','SULFATO DE SALBUTAMOL':'Salbutamol','SULFATO DE HIDROXICLOROQUINA':'Hidroxicloroquina',
             'PROPIONATO DE CLOBETASOL':'Clobetasol (propionato)','VALERATO DE BETAMETASONA':'Betametasona (valerato)',
             'DIPROPIONATO DE BETAMETASONA':'Betametasona (dipropionato)','DIPROPIONATO DE BECLOMETASONA':'Beclometasona (dipropionato)',
             'FUROATO DE MOMETASONA':'Mometasona (furoato)','ACETATO DE DEXAMETASONA':'Dexametasona (acetato)',
             'ACETATO DE PREDNISOLONA':'Prednisolona (acetato)','FOSFATO SÓDICO DE PREDNISOLONA':'Prednisolona (fosfato sódico)',
             'ACETATO DE HIDROCORTISONA':'Hidrocortisona (acetato)','NITRATO DE MICONAZOL':'Miconazol (nitrato)',
             'ACETATO DE CIPROTERONA':'Ciproterona (acetato)','FOSFATO DE CODEÍNA':'Codeína (fosfato)','SULFATO DE NEOMICINA':'Neomicina (sulfato)',
             'MALEATO DE DEXCLORFENIRAMINA':'Dexclorfeniramina','SULFATO DE GLICOSAMINA':'Glicosamina (sulfato)',
             'CITRATO DE POTÁSSIO':'Citrato de potássio','CLORETO DE BENZALCÔNIO':None,
             'TROMETAMOL CETOROLACO':'Cetorolaco trometamol','CETOROLACO TROMETAMINA':'Cetorolaco trometamol',
             'ORLIPASTAT':'Orlistate','DIMESILATO DE LISDEXANFETAMINA':'Lisdexanfetamina'}

def display_substance(sub):
    s = re.sub(r'\s+', ' ', sub).strip()
    s = re.sub(HYDR, '', s); s = re.sub(r'\s+', ' ', s).strip()
    if s in KEEP_SALT: return KEEP_SALT[s]
    for salt in sorted(SALTS, key=len, reverse=True):
        if s.startswith(salt + ' '):
            s = s[len(salt)+1:]; break
    s = s.lower()
    return s[0].upper() + s[1:]

def key_sub(disp):
    d = norm(re.sub(r'\(.*?\)', '', disp))
    d = re.sub(r'\b(sodic[oa]|potassic[oa]|calcic[oa]|magnesic[oa]|de sodio|de potassio)\b', '', d)
    return re.sub(r'\s+', ' ', d).strip()

def form_class(cls): return cls.split('-')[0] if cls in ('solid','solid-odt','solid-efev') else cls

def brand_case(p):
    p = re.sub(r'\(.*?\)|[®™]', '', p).strip()
    words = []
    for w in p.split():
        words.append(w if re.fullmatch(r'[A-Z]{1,3}\d*|\d.*', w) and len(w) <= 2 else w.capitalize())
    return ' '.join(words)

rows = list(csv.DictReader(open(sys.argv[1]), delimiter='\t'))
entries = {}  # (disp_sub, strength, form) -> info
for r in rows:
    if r['RESTRIÇÃO HOSPITALAR'] != 'Não' or ';' in r['SUBSTÂNCIA']: continue
    t = r['TIPO DE PRODUTO (STATUS DO PRODUTO)']
    if t not in ('Genérico','Similar','Novo','Biológico','Específico'): continue
    p = parse(r['APRESENTAÇÃO'])
    if not p: continue
    disp = display_substance(r['SUBSTÂNCIA'])
    if not disp: continue
    strength, form, cls = p
    k = (disp, strength, form)
    e = entries.setdefault(k, {'labs': set(), 'sold': False, 'brands': collections.Counter(), 'cls': cls,
                               'subraw': r['SUBSTÂNCIA'], 'klass': r['CLASSE TERAPÊUTICA'], 'types': set(), 'tarja': r['TARJA']})
    e['labs'].add(r['CNPJ']); e['types'].add(t)
    if r['COMERCIALIZAÇÃO 2025'] == 'Sim': e['sold'] = True
    prod = r['PRODUTO'].strip()
    if t != 'Genérico' and norm(prod)[:6] != norm(r['SUBSTÂNCIA'])[:6] and norm(disp)[:6] not in norm(prod):
        e['brands'][brand_case(prod)] += 1

# substance-level popularity
sub_labs = collections.defaultdict(set)
for (disp, s, f), e in entries.items(): sub_labs[disp] |= e['labs']

w = csv.writer(open(sys.argv[2], "w", newline=""), delimiter='\t')
w.writerow(['sub_labs','labs','sold','substance','strength','form','cls','klass','types','brands','key'])
for (disp, s, f), e in sorted(entries.items(), key=lambda kv: (-len(sub_labs[kv[0][0]]), kv[0])):
    key = f'{key_sub(disp)}|{norm(s)}|{form_class(e["cls"])}'
    w.writerow([len(sub_labs[disp]), len(e['labs']), int(e['sold']), disp, s, f, e['cls'], e['klass'], ''.join(sorted(x[0] for x in e['types'])),
                ', '.join(b for b, _ in e['brands'].most_common()), key])
print(len(entries), 'entries,', len(sub_labs), 'substances')
