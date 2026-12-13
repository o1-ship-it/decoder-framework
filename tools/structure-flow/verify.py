"""Independent replay. No flow.js, JavaScript runtime or third-party packages."""
import json
import sys
from fractions import Fraction
from pathlib import Path


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def read_json(file):
    def unique(pairs):
        result = dict(pairs)
        require(len(pairs) == len(result), "duplicate field")
        return result
    return json.loads(Path(file).read_text(encoding="utf-8-sig"), object_pairs_hook=unique)


def check_task(data):
    require(type(data) is dict and set(data) == {"bits", "target", "steps"}, "input fields")
    d, target, steps = data["bits"], data["target"], data["steps"]
    require(type(d) is int and 1 <= d <= 6, "bits")
    n = 1 << d
    require(type(target) is str and len(target) in (d, n) and set(target) <= set("01"), "target")
    require(type(steps) is list and 1 <= len(steps) <= 32, "steps")
    for step in steps:
        require(type(step) is dict and set(step) == {"name", "map"}, "step fields")
        name, table = step["name"], step["map"]
        require(type(name) is str and name.strip() and len(name.encode("utf-16-le")) <= 120, "name")
        require(type(table) is list and len(table) == n and
                all(type(y) is int and 0 <= y < n for y in table), "map")
    return d, n


def common(states, tables, chi, f):
    edges = [set() for _ in states]
    for table in tables:
        for x, y in enumerate(table):
            edges[x].add(y)
            edges[y].add(x)
    components, left = [], set(states)
    while left:
        stack = [min(left)]
        found = set(stack)
        while stack:
            new = edges[stack.pop()] - found
            found.update(new)
            stack.extend(new)
        components.append(sorted(found))
        left -= found
    masks = [m for m in states if m and all(len({chi[m][x] for x in group}) == 1
                                            for group in components)]
    fixed = all(f[x] == f[table[x]] for x in states for table in tables)
    return dict(components=components, booleanCount=str(2 ** len(components)), parityMasks=masks,
                targetInvariant=fixed)


def replay(data):
    d, n = check_task(data)
    s, orders = range(n), range(d + 1)
    tables = [step["map"] for step in data["steps"]]
    chi = [[(-1) ** ((x & m).bit_count()) for x in s] for m in s]
    target = data["target"]
    f = chi[int(target, 2)] if len(target) == d else [(-1) ** int(b) for b in target]
    path, prev, frames = list(s), None, []
    for step in [None] + tables:
        if step is not None:
            path = [step[y] for y in path]
        output = sorted(set(path))
        score, collision = Fraction(), None
        for y in output:
            xs = [x for x in s if path[x] == y]
            score += Fraction(sum(f[x] for x in xs)**2, n * len(xs))
            if collision is None:
                for x in xs[1:]:
                    if f[x] != f[xs[0]]:
                        collision = [xs[0], x, y]
                        break
        # Each disagreeing input pair must differ on a selected output coordinate.
        diffs = {path[x] ^ path[z] for x in s for z in range(x) if f[x] != f[z]}
        mask = min((m for m in s if all(m & diff for diff in diffs)),
                   key=lambda m: (m.bit_count(), m), default=None)
        require((score == 1) == (mask is not None) == (collision is None), "recovery")
        if frames:
            require(score <= Fraction(frames[-1]["score"]), "score increase")
        terms = weights = transfer = coeff = None
        if len(output) == n:
            # Direct character sums, no butterfly transform.
            coeff = {m: sum(f[x]*chi[m][path[x]] for x in s) for m in s}
            coeff = {m: v for m, v in coeff.items() if v}
            terms = [[m, str(Fraction(v, n))] for m, v in coeff.items()]
            weights = [str(Fraction(sum(v*v for m, v in coeff.items() if m.bit_count() == k),
                                    n*n)) for k in orders]
            if prev is not None:
                # One-step change of basis, never reuse the producer's projected vectors.
                nums = [[0 for _ in orders] for _ in orders]
                for m, a in prev.items():
                    for r, b in coeff.items():
                        inner = sum(chi[m][y]*chi[r][step[y]] for y in s)
                        nums[m.bit_count()][r.bit_count()] += a*b*inner
                transfer = [[str(Fraction(v, n**3)) for v in row] for row in nums]
        frames.append(dict(imageSize=len(output), score=str(score), exactMask=mask,
                           collision=collision, terms=terms, weights=weights, transfer=transfer))
        prev = coeff
    return dict(schema="structure-flow/1", input=data, common=common(s, tables, chi, f), frames=frames)


def compare(want, got, path="$"):
    require(type(got) is type(want), path + " type")
    if type(want) is dict:
        require(got.keys() == want.keys(), path + " fields")
        for k in want:
            compare(want[k], got[k], path + "." + k)
    elif type(want) is list:
        require(len(got) == len(want), path + " length")
        for i, item in enumerate(want):
            compare(item, got[i], f"{path}[{i}]")
    else:
        require(want == got, path + " mismatch")


def verify(data, cert):
    compare(replay(data), cert)


if __name__ == "__main__":
    try:
        require(len(sys.argv) == 3, "python -B verify.py input.json certificate.json")
        verify(read_json(sys.argv[1]), read_json(sys.argv[2]))
    except (ValueError, OSError, RecursionError) as error:
        sys.exit("FAIL | " + str(error))
    print("PASS | independently replayed all fields")
