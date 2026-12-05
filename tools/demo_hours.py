# Adds made-up sign-in hours, pay rates and labor rules to www/demo.json for the ?demo link.
# Dates are "@m+N" (days from this week's Monday), like the rest of the demo.
import json, random
random.seed(7)
path = 'www/demo.json'
d = json.load(open(path))
pw = {j['id']: (j.get('pw') or {}).get('rate') for j in d['jobs']}
pay = {'Alex Rivera': 38.0, 'Sam Ortiz': 29.5, 'Casey Brooks': 27.0, 'Drew Nolan': 24.0}
people = list(pay)
sched = {}
for s in d['schedule']:
    if s.get('job'):
        for n in s['crew']:
            sched[(s['date'], n)] = (s['job'], s.get('start') or '07:00')
older = ['D-098', 'D-098', 'D-101', 'D-103']
hours, row = [], 2
def hm(m): return '%02d:%02d' % (m // 60, m % 60)
def add(day, who, job, tin, tout, flag='', note='', lunch_ok=True, lunch_force=False):
    global row
    span = tout - tin if tout else 0
    lunch = 30 if lunch_force or (span > 5 * 60 and lunch_ok) else 0
    rate = pw.get(job) or pay[who]
    hours.append({'row': row, 'date': '@m%+d' % day, 'job': job, 'who': who, 'in': hm(tin), 'out': hm(tout) if tout else '',
                  'lunch': lunch if tout else 0, 'type': 'PW' if pw.get(job) else 'Reg', 'rate': rate, 'note': note, 'flag': flag})
    row += 1
# Sign-in history is made up in the app itself (demoLabor in src/main.js) so it always lines up with today.
PALETTE = ['#22a861', '#2f7be0', '#eba312', '#ec5b37', '#8b5cf6', '#0ea5a5', '#e0418f', '#7fae12', '#b5793a', '#4f6bd8', '#1f4e9c', '#6b7a8f', '#821717', '#824417', '#826717', '#678217', '#3b8217', '#17823b', '#178270', '#176782', '#174482', '#201782', '#551782', '#821770', '#da6262', '#da9462', '#dabc62', '#bcda62', '#8ada62', '#62da8a', '#62dac6', '#62bcda', '#6294da', '#6c62da', '#a862da', '#da62c6', '#914646', '#916546', '#917e46', '#7e9146', '#5f9146', '#46915f', '#469184', '#467e91', '#466591', '#4c4691', '#714691', '#914684']
order = sorted({s['job'] for s in d['schedule'] if s.get('job')}); order += [j['id'] for j in d['jobs'] if j['id'] not in order]
for j in d['jobs']: j['color'] = PALETTE[order.index(j['id']) % len(PALETTE)]
d['pay'] = pay
d['laborRules'] = {'ot': True, 'lunch': 30, 'lunchOver': 5, 'close': '19:00', 'burden': 0}
json.dump(d, open(path, 'w'), separators=(',', ':'))
print(len(hours), 'entries')
