# Reads every sheet of the CMED PMC workbook (xlsx, needs openpyxl), finds the header row (first
# cell starting with SUBST) and writes the data rows as TSV. Usage: export_pmc.py lista.xlsx pmc.tsv
import sys, openpyxl, csv
wb = openpyxl.load_workbook(sys.argv[1], read_only=True)
out = csv.writer(open(sys.argv[2], 'w', newline=''), delimiter='\t')
n = 0
for ws in wb.worksheets:
    header = None
    for row in ws.iter_rows(values_only=True):
        vals = ['' if v is None else str(v).strip() for v in row]
        if header is None:
            if vals and vals[0].upper().startswith('SUBST'):
                header = vals
                print('SHEET', ws.title, 'HEADER', header)
                if n == 0: out.writerow(vals)
            continue
        if vals and vals[0]:
            out.writerow(vals); n += 1
print('rows', n)
