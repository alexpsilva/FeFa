# Merges the current catalog file with the entries picked from candidates.tsv and writes the new
# catalog. Usage: merge_catalog.py candidates.tsv data/catalogo-inicial.txt always-include.txt 6 4 out.txt
# (6 = a substance sold by at least 6 laboratories, 4 = a strength and form sold by at least 4).
import csv, sys, re, unicodedata, collections
cand_path, cur_path, force_path, MIN_SUB, MIN_E, out_path = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5]), sys.argv[6]

def norm(s):
    s = unicodedata.normalize('NFD', s); s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return re.sub(r'\s+', ' ', s.lower()).strip()

def key_sub(disp):
    d = norm(re.sub(r'\(.*?\)', '', disp))
    d = re.sub(r'\b(sodic[oa]|potassic[oa]|calcic[oa]|magnesic[oa]|de sodio|de potassio)\b', '', d)
    return re.sub(r'\s+', ' ', d).strip()

def amount(strength):
    """Strength as (number in a base unit, unit kind) so 0,075 mg == 75 mcg and 1 g == 1000 mg."""
    m = re.match(r'([\d.]+(?:,\d+)?)\s*(mg|mcg|g|UI|%)(/.*)?$', strength.strip())
    if not m: return norm(strength)
    v = float(m.group(1).replace('.', '').replace(',', '.')) if re.fullmatch(r'\d{1,3}(\.\d{3})+(,\d+)?', m.group(1)) else float(m.group(1).replace(',', '.'))
    f = {'mg': 1, 'mcg': 0.001, 'g': 1000}.get(m.group(2))
    if f: v *= f
    return f'{round(v, 6)}{"mass" if f else m.group(2)}{norm(m.group(3) or "")}'

def fclass(form):
    f = norm(form)
    if 'liberacao prolongada' in f or 'liberacao modificada' in f or 'liberacao controlada' in f: return 'prol'
    if 'liberacao retardada' in f: return 'ret'
    if 'sublingual' in f: return 'subl'
    if 'efervescente' in f: return 'efev'
    if f.startswith(('comprimido', 'capsula', 'drágea')) and 'inalacao' not in f: return 'solid'
    if 'gotas' in f: return 'drops'
    if any(w in f for w in ('xarope', 'elixir', 'suspensao oral', 'solucao oral', 'granulado')): return 'oral-liq'
    if 'vaginal' in f: return 'vag'
    if 'colirio' in f or 'oftalmic' in f: return 'oft'
    if 'nasal' in f: return 'nasal'
    if 'aerossol' in f or 'inalacao' in f: return 'inhal'
    if any(w in f for w in ('creme', 'pomada', 'gel', 'locao', 'topica', 'capilar', 'xampu')): return 'topic-' + f.split()[0]
    return f

def key(sub, strength, form): return (key_sub(sub), amount(strength), fclass(form))

EXCL_CLASS = ('L1', 'L4', 'V', 'T', 'K')
EXCL_SUB = {'Abiraterona', 'Bosentana', 'Dolutegravir sódico', 'Fingolimode', 'Riluzol', 'Cinacalcete', 'Mecobalamina',
            'Racealfatocoferol', 'Diclofenaco colestiramina'}
force = [l.strip().lower() for l in open(force_path) if l.strip()]
cand = list(csv.DictReader(open(cand_path), delimiter='\t'))

# Brand names by key, from every CMED entry (also those not picked)
brands_by_key = collections.defaultdict(collections.Counter)
for r in cand:
    for i, b in enumerate([x for x in r['brands'].split(', ') if x]):
        brands_by_key[key(r['substance'], r['strength'], r['form'])][b] += len(r['brands'].split(', ')) - i

entries = {}  # key -> name
header = []
for line in open(cur_path):
    line = line.rstrip('\n')
    if line.startswith('#') or not line.strip():
        if not entries: header.append(line)
        continue
    name = line.split('|')[0].strip()
    m = re.match(r'(.+?) ((?:[\d.,]+ ?(?:mg|mcg|g|UI|%)(?:/[^, ]+(?: [^, ]+)?)?)(?: \+ [\d.,]+ ?(?:mg|mcg|g|UI|%))*),\s*(.+)$', name)
    k = key(m.group(1), m.group(2), m.group(3)) if m and '+' not in m.group(2) else ('raw', norm(name))
    entries[k] = name

added = 0
for r in cand:
    if r['klass'].startswith(EXCL_CLASS) or r['types'] == 'B' or r['sold'] != '1' or r['substance'] in EXCL_SUB: continue
    forced = any(r['substance'].lower().startswith(f) for f in force)
    if not ((int(r['sub_labs']) >= MIN_SUB and int(r['labs']) >= MIN_E) or forced): continue
    k = key(r['substance'], r['strength'], r['form'])
    if k in entries: continue
    entries[k] = f"{r['substance']} {r['strength']}, {r['form']}"
    added += 1

lines = []
nb = 0
for k, name in entries.items():
    bs = [b for b, _ in brands_by_key.get(k, collections.Counter()).most_common(12) if not norm(b).startswith('vitamina')][:10]
    nb += len(bs)
    lines.append(name + (' | ' + ', '.join(bs) if bs else ''))
lines.sort(key=norm)
with open(out_path, 'w') as f:
    f.write('\n'.join(header).rstrip('\n') + '\n' + '\n'.join(lines) + '\n')
print(f'{len(entries)} entries ({added} new), {nb} brand names, {sum(1 for l in lines if "|" in l)} with brands')
