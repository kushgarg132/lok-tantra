#!/usr/bin/env python3
"""Story 10.2: builds prisma/data/eci/assembly-constituencies.json from the official delimitation orders.

    python3 -I build-assembly-constituencies.py <folder> <out.json>

<folder> holds the text of the three official PDFs (`pdftotext -layout`; URLs in SOURCES below) and the check lists:
    order-2008.txt   Delimitation of Parliamentary and Assembly Constituencies Order, 2008
    assam-2023.txt   Assam final papers, pages 13-15 (Paper 5)
    jk-2022.txt      J&K Official Gazette, 5 May 2022
    wiki/<State>.json {"text": wikitext, "rev": id} of Wikipedia's "List of constituencies of the <State> Legislative Assembly"

Numbers, names and reservation come from the orders. The Wikipedia lists are an independent check of every seat, the
source of the common spelling kept as an alias, and of spacing when the letters are the same. Any unexplained difference
stops the build.
"""
import collections, difflib, json, os, re, sys, unicodedata

DIR, OUT = sys.argv[1:3]
read = lambda f: open(os.path.join(DIR, f), encoding="utf8").read().replace("\f", "\n")

# State -> (ISO code, seats, SC, ST). Seats and reservation: Schedule II of the 2008 order. Later: Assam (2023 order), J&K
# (2022 order), Andhra Pradesh and Telangana (the 294 seats of 2008, split 175 + 119 in 2014), Uttar Pradesh (below).
STATES = {
    "Andhra Pradesh": ("AP", 175, 29, 7), "Arunachal Pradesh": ("AR", 60, 0, 59), "Assam": ("AS", 126, 9, 19), "Bihar": ("BR", 243, 38, 2),
    "Chhattisgarh": ("CG", 90, 10, 29), "Delhi": ("DL", 70, 12, 0), "Goa": ("GA", 40, 1, 0), "Gujarat": ("GJ", 182, 13, 27),
    "Haryana": ("HR", 90, 17, 0), "Himachal Pradesh": ("HP", 68, 17, 3), "Jammu and Kashmir": ("JK", 90, 7, 9), "Jharkhand": ("JH", 81, 9, 28),
    "Karnataka": ("KA", 224, 36, 15), "Kerala": ("KL", 140, 14, 2), "Madhya Pradesh": ("MP", 230, 35, 47), "Maharashtra": ("MH", 288, 29, 25),
    "Manipur": ("MN", 60, 1, 19), "Meghalaya": ("ML", 60, 0, 55), "Mizoram": ("MZ", 40, 0, 39), "Nagaland": ("NL", 60, 0, 59),
    "Odisha": ("OD", 147, 24, 33), "Puducherry": ("PY", 30, 5, 0), "Punjab": ("PB", 117, 34, 0), "Rajasthan": ("RJ", 200, 34, 25),
    "Sikkim": ("SK", 32, 2, 0), "Tamil Nadu": ("TN", 234, 44, 2), "Telangana": ("TS", 119, 19, 12), "Tripura": ("TR", 60, 10, 20),
    "Uttar Pradesh": ("UP", 403, 84, 2), "Uttarakhand": ("UK", 70, 13, 2), "West Bengal": ("WB", 294, 68, 16),
}
SCHEDULES = {
    "III": "Andhra Pradesh", "IV": "Arunachal Pradesh", "VI": "Bihar", "VII": "Chhattisgarh", "VIII": "Goa", "IX": "Gujarat", "X": "Haryana",
    "XI": "Himachal Pradesh", "XIII": "Jharkhand", "XIV": "Karnataka", "XV": "Kerala", "XVI": "Madhya Pradesh", "XVII": "Maharashtra",
    "XVIII": "Manipur", "XIX": "Meghalaya", "XX": "Mizoram", "XXI": "Nagaland", "XXII": "Odisha", "XXIII": "Punjab", "XXIV": "Rajasthan",
    "XXV": "Sikkim", "XXVI": "Tamil Nadu", "XXVII": "Tripura", "XXVIII": "Uttar Pradesh", "XXIX": "Uttarakhand", "XXX": "West Bengal",
    "XXXI": "Delhi", "XXXII": "Puducherry",
}
ECI = "https://www.eci.gov.in/Documents/Delimitation/"
NOTE = "Constituency numbers, names and reservation are public electoral facts from an official order; no text of the order is copied"
SOURCES = {
    "order-2008": {"publisher": "Election Commission of India", "title": "Delimitation of Parliamentary and Assembly Constituencies Order, 2008",
        "url": ECI + "DelimitationofParliamentaryAssemblyConstituenciesOrder-2008(English).pdf", "retrievedOn": "2026-12-26", "licenceNote": NOTE},
    "assam-2023": {"publisher": "Election Commission of India", "title": "Delimitation of Assam: Final Papers 1 to 7 (order of 11 August 2023)",
        "url": ECI + "FINAL-PAPERS1-7.pdf", "retrievedOn": "2026-12-26", "licenceNote": NOTE},
    "jk-2022": {"publisher": "Delimitation Commission, in the J&K Official Gazette of 5 May 2022", "title": "Delimitation of Jammu & Kashmir: final order",
        "url": "https://web.archive.org/web/20220924222358/https://ceojk.nic.in/pdf/Delimitation/English%20Final%20JK.pdf", "retrievedOn": "2026-12-26",
        "licenceNote": NOTE + ". Read from the Internet Archive's copy: ceojk.nic.in did not answer"},
}
# Dates of the later orders. The 2008 order prints no date for its schedules, so those rows have none.
VALID_FROM = {"Assam": "2023-08-11", "Jammu and Kashmir": "2022-05-05"}

# Reservation that the schedule does not print or that changed later.
RESERVATION = {
    ("Mizoram", 23): "ST",  # "(ST)" missing in Table A; Schedule II counts 39 ST of 40
    ("Nagaland", 25): "ST", ("Nagaland", 26): "ST", ("Nagaland", 27): "ST",  # not marked in Table A; Schedule II counts 59 ST of 60, all but Dimapur-I
    ("Tripura", 33): "SC", ("Tripura", 44): "ST",  # printed on a later line of the cell
    ("Uttar Pradesh", 402): "ST", ("Uttar Pradesh", 403): "ST",  # ST since the notification of 13 January 2014, upheld by the Allahabad High Court
    ("Sikkim", 32): "SANGHA",
}
# Names the text layer breaks or the order misprints; the order's own parliamentary tables or its extent column has the right one.
NAMES = {
    ("Andhra Pradesh", 140): "Banaganapalle", ("Assam", 88): "Dibrugarh", ("Assam", 109): "Howraghat", ("Assam", 126): "Ram Krishna Nagar",
    ("Bihar", 160): "Dhoraiya", ("Gujarat", 141): "Vadodara City",
    ("Jammu and Kashmir", 45): "Srigufwara-Bijbehara", ("Jammu and Kashmir", 46): "Shangus-Anantnag East",
    ("Jammu and Kashmir", 58): "Shri Mata Vaishno Devi", ("Jammu and Kashmir", 74): "R.S. Pura-Jammu South", ("Jammu and Kashmir", 83): "Kalakote-Sunderbani",
    ("Karnataka", 128): "Chikkanayakanahalli", ("Karnataka", 151): "K.R. Pura", ("Karnataka", 153): "Yeshvanthapura",
    ("Kerala", 84): "Kunnathunad", ("Madhya Pradesh", 117): "Lakhnadon", ("Madhya Pradesh", 128): "Pandhurna", ("Manipur", 35): "Khangabok",
    ("Meghalaya", 43): "William Nagar", ("Odisha", 11): "Raghunathpali", ("Odisha", 43): "Bhandaripokhari", ("Odisha", 90): "Barabati-Cuttack",
    ("Odisha", 104): "Jagatsinghpur", ("Odisha", 112): "Bhubaneswar Central (Madhya)", ("Odisha", 125): "Kabisuryanagar", ("Odisha", 137): "Paralakhemundi", ("Odisha", 139): "Bissam Cuttack",
    ("Rajasthan", 65): "Alwar Rural", ("Rajasthan", 101): "Ajmer South", ("Sikkim", 18): "West Pendam", ("Sikkim", 32): "Sangha",
    ("Telangana", 86): "Devarakonda", ("Tripura", 33): "Kakraban-Salgarh", ("West Bengal", 19): "Dabgram-Fulbari",
    ("West Bengal", 110): "Dum Dum Uttar", ("West Bengal", 115): "Rajarhat New Town", ("West Bengal", 130): "Patharpratima",
    ("West Bengal", 170): "Howrah Uttar", ("West Bengal", 182): "Udaynarayanpur", ("West Bengal", 189): "Chandannagar", ("West Bengal", 249): "Ranibandh", ("West Bengal", 281): "Asansol Uttar",
}
# Same seat, unlike names: the order's name and the common or newer one.
RENAMED = {("Andhra Pradesh", 57), ("Chhattisgarh", 48), ("Chhattisgarh", 63), ("Karnataka", 88), ("Karnataka", 151), ("Kerala", 23),
    ("Madhya Pradesh", 98), ("Madhya Pradesh", 100), ("Madhya Pradesh", 137), ("Madhya Pradesh", 216), ("Madhya Pradesh", 217),
    ("Uttar Pradesh", 261), ("Uttar Pradesh", 262), ("Uttar Pradesh", 263)}

RES = re.compile(r"\(\s*(SC|ST|BL|SANGHA)\s*\)", re.I)
bare = lambda n: re.sub(r"\s+", " ", RES.sub("", n)).strip(" -.")
kind = lambda n: m[1].upper() if (m := RES.search(n)) else "GEN"
letters = lambda s: re.sub("[^a-z]", "", unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower())


# ── The 2008 order: "<no>. <name>   <extent>", the name often running over the next lines of the left column ──
START = re.compile(r"^(\s{0,8})0*(\d{1,3})\s*([.\-–—]|\s)?\s*[-–—.]?\s*(?=[A-Za-z]|\s{8,}\d)")
def order_2008():
    text = read("order-2008.txt").split("\n")
    heads = [(i, m[1]) for i, l in enumerate(text) if (m := re.match(r"^\s*SCHEDULE\s*[-–]?\s*([IVXL]+)\s*$", l))] + [(len(text), "")]
    out = {}
    for k, (a, roman) in enumerate(heads):
        if roman not in SCHEDULES: continue
        L = text[a + 1:heads[k + 1][0]]
        L = L[:next((i for i, l in enumerate(L) if i > 3 and re.search(r"(TABLE|PART)\s*[-–—]?\s*B\b", l)), len(L))]
        rows = {}
        for i, l in enumerate(L):
            m = START.match(l)
            if not m or int(m[2]) != len(rows) + 1 or re.match(r"^\s*\d+\s*[-–—]\s*DISTRICT", l, re.I): continue
            rest = l[m.end():]
            p = ["", rest] if rest[:1].isdigit() else re.split(r"\s{2,}", rest.strip(), maxsplit=1)
            name, col = p[0], l.find(p[1], m.end() + len(p[0])) if len(p) > 1 else None
            if col is None:  # one space before the extent: use the indent of the lines that follow
                ind = [x for x in (len(y) - len(y.lstrip()) for y in L[i + 1:i + 4] if y.strip() and not START.match(y)) if 10 <= x <= 32]
                if ind and len(l) > min(ind): col = min(ind); name = l[m.end():col].strip()
            lim = (col or 19) - 1
            for y in L[i + 1:i + 4]:
                n = START.match(y)
                if not y.strip() or (n and int(n[2]) == len(rows) + 2): break
                if len(y) - len(y.lstrip()) >= lim - 1 or not re.match(r"^\s*[A-Za-z(]", y): break
                if len(y) > lim and y[lim - 1:lim + 1].strip() and y[lim] != " " and not re.search(r"\s{2,}", y.strip()): break
                name += " " + re.split(r"\s{2,}", y.strip())[0]
            rows[len(rows) + 1] = (bare(name), kind(name))
        out[SCHEDULES[roman]] = rows
    ap = out["Andhra Pradesh"]
    if len(ap) != 294: raise SystemExit(f"Andhra Pradesh: {len(ap)} seats in the 2008 order, expected 294")
    out["Telangana"] = {k: v for k, v in ap.items() if k <= 119}
    out["Andhra Pradesh"] = {k - 119: v for k, v in ap.items() if k > 119}
    out["Sikkim"][32] = ("Sangha", "SANGHA")  # note to Schedule II: one seat for Sanghas, without an area
    return out

def assam_2023():
    rows, district = {}, True  # a district's own total comes first after a blank line
    for l in read("assam-2023.txt").split("\n"):
        m = re.match(r"^\s{0,3}(\d{1,3})\s*-\s*(\S.*?)\s{2,}\d", l)
        if m and not district and int(m[1]) == len(rows) + 1: rows[int(m[1])] = (bare(m[2]), kind(m[2]))
        district = not l.strip() or bool(district and not m)
    return rows

def jk_2022():
    rows = {}
    for l in read("jk-2022.txt").split("TABLE–B")[0].split("TABLE–A")[-1].split("\n"):
        m = re.match(r"^\s{0,3}(\d{1,2})\s{2,}(\S.*?)\s{2,}\S", l)
        if m and int(m[1]) == len(rows) + 1: rows[int(m[1])] = (bare(m[2]), kind(m[2]))
    return rows


# ── Wikipedia lists: a table with the seat number and name in its first two columns ──
def cell(c):
    c = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->", "", c, flags=re.S)
    m = re.match(r'^((?:\s*[a-z-]+\s*=\s*(?:"[^"]*"|[^\s|]+))+)\s*\|(?!\|)', c)
    attrs, body = (m[1], c[m.end():]) if m else ("", c)
    body = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", body)
    span = lambda a: int(x[1]) if (x := re.search(a + r'\s*=\s*"?(\d+)', attrs)) else 1
    return re.sub(r"\s+", " ", re.sub(r"<[^>]*>|'''?|\{\{[^}]*\}\}", " ", body)).strip(" |"), span("rowspan"), span("colspan")

def grid(table):
    rows, span = [], {}
    for raw in re.split(r"\n\|-[^\n]*", table):
        cells = []
        for l in raw.split("\n"):
            if re.match(r"^\s*(\{\||\|\}|\|\+)", l): continue
            if l[:1] in ("|", "!"): cells += re.split(r"\|\|" if l[0] == "|" else r"\|\||!!", l[1:])
            elif cells: cells[-1] += "\n" + l
        if not cells: continue
        out, keep, c = {}, {}, 0
        for x in cells + [None]:
            while c in span:
                v, n = span.pop(c); out[c] = v; c += 1
                if n > 1: keep[c - 1] = (v, n - 1)
            if x is None: break
            v, down, across = cell(x)
            for _ in range(across):
                out[c] = v
                if down > 1: keep[c] = (v, down - 1)
                c += 1
        span = {**{k: (v, n - 1) for k, (v, n) in span.items() if n > 1}, **keep}
        rows.append([out.get(i, "") for i in range(max(out) + 1)])
    return rows

def wiki(state, seats):
    for table in re.findall(r"\{\|.*?\n\|\}", json.loads(read(f"wiki/{state}.json"))["text"], re.S):
        rows = {}
        for r in grid(table):
            if len(r) > 1 and re.fullmatch(r"\d{1,3}", r[0]) and re.search("[A-Za-z]", r[1]): rows.setdefault(int(r[0]), bare(r[1]))
        if set(rows) == set(range(1, seats + 1)): return rows
    raise SystemExit(f"{state}: no complete Wikipedia table")


def tidy(n):
    n = re.sub(r"\s*[-–—]\s*", "-", n.replace("’", "'"))
    if n.upper() == n: n = re.sub(r"[A-Z]+", lambda m: m[0] if re.fullmatch("I{1,3}|IV", m[0]) else m[0].capitalize(), n)
    return n[:1].upper() + n[1:]

official = {**order_2008(), "Assam": assam_2023(), "Jammu and Kashmir": jk_2022()}
rows, problems, aliases = [], [], 0
for state, (iso, seats, sc, st) in STATES.items():
    got, check = official[state], wiki(state, seats)
    if set(got) != set(range(1, seats + 1)): problems.append(f"{state}: {len(got)} seats, expected {seats}"); continue
    count = collections.Counter()
    for no in range(1, seats + 1):
        key, (name, res) = (state, no), got[no]
        name, res = NAMES.get(key) or tidy(name), RESERVATION.get(key, res)
        common = tidy(check[no])
        if letters(common) != letters(name): common = re.sub(r"\s*\(.*\)$|,.*$", "", common)  # "Kalol (Gandhinagar)" is Wikipedia's own way to tell two apart
        if letters(name) == letters(common):
            if key not in NAMES and common.isascii(): name = common  # same letters: the cleaner spacing and capitals
            common = None
        elif key not in RENAMED and difflib.SequenceMatcher(None, letters(name), letters(common)).ratio() < 0.72:
            problems.append(f"{state} {no}: {name!r} in the order, {common!r} on Wikipedia")
        count[res] += 1
        row = {"stateIso": f"IN-{iso}", "number": no, "name": name, "reservation": res}
        if common: row["alias"] = common; aliases += 1
        rows.append(row)
    if (count["SC"], count["ST"]) != (sc, st): problems.append(f"{state}: {count['SC']} SC and {count['ST']} ST, expected {sc} and {st}")
if problems: raise SystemExit("\n".join(problems))

special = {"Assam": "assam-2023", "Jammu and Kashmir": "jk-2022"}
states = [{"stateIso": f"IN-{iso}", "source": special.get(s, "order-2008"), "validFrom": VALID_FROM.get(s)} for s, (iso, *_) in STATES.items()]
line = lambda x: json.dumps(x, ensure_ascii=False)
with open(OUT, "w", encoding="utf8") as f:
    f.write('{\n "sources": ' + json.dumps(SOURCES, ensure_ascii=False, indent=1).replace("\n", "\n ") + ',\n "states": [\n  ' + ",\n  ".join(map(line, states))
        + '\n ],\n "rows": [\n  ' + ",\n  ".join(map(line, rows)) + "\n ]\n}\n")
print(f"{len(rows)} seats in {len(states)} States and UTs, {aliases} with a second spelling")
