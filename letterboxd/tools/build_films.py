"""Build letterboxd/data/films.json from github.com/prust/wikipedia-movie-data (movies.json).
Usage: python3 build_films.py movies.json films.json"""
import json, re, sys, collections
src, out = sys.argv[1:3]
# A name: capitalised words, initials and particles.
W = r"(?:[A-Z]\.(?:-?[A-Z]\.)*|[A-ZÀ-ÖØ-Þ][\w'’\-]*)"
NAME = rf"{W}(?: (?:{W}|de|del|la|von|van|der|da|di|le))*(?:,? (?:Jr|Sr)\.)?"
PAT = re.compile(rf"\bdirected(?:, [\w\- ,]{{0,40}})?(?: and [\w\-]+){{0,2}} by (?:the )?(?:[a-z\-]+ )?({NAME})(?:(?:,)? and ({NAME}))?")
FIX = {'Sport': 'Sports'}
gi, ni, films = {}, {}, []
def idx(d, k): return d.setdefault(k, len(d))
seen = set(); nd = 0
for m in json.load(open(src, encoding='utf-8')):
    k = (m['title'], m['year'])
    if k in seen: continue
    seen.add(k)
    genres = [FIX.get(g, g) for g in m['genres']]
    cast = [c for c in m['cast'] if 3 < len(c) < 40][:8]
    d = PAT.search(m.get('extract') or '')
    dirs = [re.sub(r"['’]s?$", '', x) for x in d.groups() if x] if d else []
    if len(dirs) == 2 and ' ' not in dirs[0] and ' ' in dirs[1]:  # "Joel and Ethan Coen"
        dirs[0] += ' ' + dirs[1].split()[-1]
    dirs = [x for x in dirs if ' ' in x or x in ('McG', 'Tarsem')]
    if not (genres or cast or dirs): continue
    nd += bool(dirs)
    films.append([m['title'], m['year'], [idx(gi, g) for g in genres], [idx(ni, x) for x in dirs], [idx(ni, x) for x in cast]])
json.dump({'source': 'https://github.com/prust/wikipedia-movie-data', 'genres': list(gi), 'people': list(ni), 'films': films},
          open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(films), 'films', nd, 'with director')
c = collections.Counter(p for f in films for p in f[3]); names = list(ni)
print([(names[i], n) for i, n in c.most_common(40)])
