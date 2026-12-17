"""Seeded dungeon routes, encounter budgets and placement on NWN2 area templates."""
from collections import deque
from math import ceil, dist, sqrt
from random import Random


ROUTES = ("branching_wings", "serpentine_gauntlet", "central_hub", "loop_catacomb")


def seed_number(value):
    text = str(value or "").strip() if value != 0 else "0"
    if text.lower() in ("", "none", "null", "auto", "random"):
        from secrets import randbelow
        return 100000 + randbelow(900000)
    if text.isdecimal() and len(text) <= 15:
        return int(text)
    return sum(ord(c) * (i + 1) for i, c in enumerate(text)) % 900000 + 100000


def connect_rooms(rooms, kind):
    """Keep the last two rooms on the mandatory path. No secret is required."""
    n = len(rooms)
    links = []
    coords = []

    def link(a, b, secret=False):
        if a == b or any({x, y} == {a, b} for x, y, _ in links):
            return
        links.append((a, b, secret))

    if kind == "branching_wings" and n >= 6:
        # Two parallel paths, with optional cross-cuts between wings.
        coords.append((0, 1))
        for i in range(1, n - 2):
            coords.append(((i + 1) // 2, 0 if i % 2 else 2))
            link(max(0, i - 2), i)
            if i % 4 == 2:
                link(i - 1, i, True)
        x = ceil((n - 3) / 2)
        coords.extend([(x + 1, 1), (x + 2, 1)])
        link(n - 4, n - 2)
        link(n - 3, n - 2)
        link(n - 2, n - 1)
    elif kind == "central_hub" and n >= 5:
        # Small successive junctions instead of 18 exits on the spawn door.
        coords.append((0, 1))
        hub = 0
        x = 0
        for i in range(1, n):
            link(hub, i)
            if i >= n - 2 or (i - 1) % 3 == 0:
                hub = i
                x += 1
                coords.append((x, 1))
            else:
                coords.append((x, 0 if i % 3 else 2))
    else:
        cols = ceil(sqrt(n * 1.5))
        for i in range(n):
            y, x = divmod(i, cols)
            coords.append((cols - 1 - x if y % 2 else x, y))
            if i:
                link(i - 1, i)
        if kind == "loop_catacomb" and n >= 5:
            # Connect neighboring rows on the opposite side from each turn.
            for i in range(cols, n - 2, cols):
                j = min(i + cols - 1, n - 3)
                if j > i:
                    link(2 * i - j - 1, j)
            link(0, min(n - 3, cols - 1), True)
    max_x, max_y = map(max, zip(*coords))
    for r, (x, y) in zip(rooms, coords):
        r.update(gridX=x, gridY=y, x=round(165 + 70*x/max(1, max_x), 1),
                 y=round(114 + 62*y/max_y, 1) if max_y else 145)
    return [{"from": rooms[i]["id"], "to": rooms[j]["id"],
             "type": "secret" if secret else "stairs" if rooms[i]["level"] != rooms[j]["level"] else "corridor"}
            for i, j, secret in links]


def budget_encounters(rooms, target, seed):
    """Reserve unique bosses, then apportion the remaining slots by squad weight."""
    groups = []
    for room in rooms[1:-1]:
        for e in room["encounters"]:
            singleton = e["behavior"] == "boss"
            groups.append((room, e, int(e["count"]), singleton))
        room["encounters"] = []
    remaining = target - 1  # final boss
    rng = Random(seed)
    rng.shuffle(groups)
    groups.sort(key=lambda g: (not (g[0].get("isMiniBoss") and g[3]), not g[3]))
    allocation = [0] * len(groups)
    while remaining:
        available = [i for i, (_, _, _, unique) in enumerate(groups) if not unique or not allocation[i]]
        if not available:
            raise ValueError("No eligible room for the requested encounters.")
        i = min(available, key=lambda k: (allocation[k] / groups[k][2], k))
        allocation[i] += 1
        remaining -= 1
    for (room, enc, _, _), count in zip(groups, allocation):
        # Both exporters and the chamber editor support squads of six.
        while count > 0:
            room["encounters"].append(dict(enc, count=min(6, count)))
            count -= 6
    for r in rooms[1:-1]:
        if not r["encounters"] and r["archetype"] != "treasure_vault":
            r["tierLabel"] = "Hazard" if r.get("traps") else "Exploration"


def floor_candidates(fp, spots):
    """Tile adjacency estimates progression. It cannot establish walkmesh reachability."""
    size = fp["tileSize"]
    def tile(p):
        return (int((p[0] - fp.get("originX", 0)) // size), int((p[1] - fp.get("originY", 0)) // size))
    floors = set(map(tuple, fp["floorTiles"]))
    start = tile(fp["entrySpot"])
    depth = {start: 0}
    queue = deque([start])
    while queue:
        x, y = queue.popleft()
        for near in ((x+1, y), (x-1, y), (x, y+1), (x, y-1)):
            if near in floors and near not in depth:
                depth[near] = depth[x, y] + 1
                queue.append(near)
    return {tuple(pt): depth[tile(pt)] for pt in spots
            if tile(pt) in depth and dist(pt, fp["entrySpot"]) >= 22.1}


def place_zones(rooms, fp, seed):
    """Spread zones across original actor and waypoint locations on connected tiles."""
    entry = fp["entrySpot"]
    depths = floor_candidates(fp, fp["walkableSpots"])
    if len(depths) < len(rooms) - 1:
        return False
    rng = Random(seed)
    order = list(depths)
    rng.shuffle(order)
    boss = max(order, key=lambda p: (depths[p], dist(entry, p)))
    chosen = [boss]
    for _ in rooms[1:-1]:
        best = max((p for p in order if p not in chosen),
                   key=lambda p: min(dist(p, q) for q in chosen + [entry]) * rng.uniform(.84, 1.16))
        chosen.append(best)
    chosen.sort(key=lambda p: (depths[p], dist(entry, p)))
    for r, point in zip(rooms, [entry] + chosen):
        r["worldPos"] = list(point)
    return True


def encounter_positions(rooms, fp, spots, entry):
    """Prefer original positions close to each zone. Reserve the boss and vault first."""
    candidates = list(floor_candidates(fp, spots))
    if not candidates:
        raise ValueError("No floor positions outside the 22 m entrance buffer. Choose another area.")
    positions = {}
    occupied = []
    vaults = [r["worldPos"] for r in rooms if r.get("worldPos") and r.get("archetype") == "treasure_vault" and not r.get("encounters")]
    cast = [r["worldPos"] for r in rooms if r.get("worldPos") and (r.get("npc") or r.get("npcs"))]
    for i in [len(rooms)-1, *range(len(rooms)-1)]:
        room = rooms[i]
        anchor = room.get("worldPos") or candidates[min(len(candidates)-1, i * len(candidates)//len(rooms))]
        for j, enc in enumerate(room.get("encounters", [])):
            for k in range(int(enc["count"])):
                def usable(p):
                    return (dist(p, entry) >= 22.05 and all(dist(p, q) >= 2.15 for q in occupied)
                            and all(dist(p, q) >= 4 for q in vaults)
                            and all(dist(p, q) >= 1.5 for q in cast))
                eligible = [p for p in candidates if usable(p)]
                if not eligible:
                    # Overflow only on the same floor tile as a known actor. Verify in Toolset.
                    def offsets():
                        for x, y in candidates:
                            for dx, dy in ((2.4,0), (-2.4,0), (0,2.4), (0,-2.4), (2,2), (-2,2), (2,-2), (-2,-2)):
                                pt = (round(x+dx, 2), round(y+dy, 2))
                                if (int(pt[0]//9), int(pt[1]//9)) == (int(x//9), int(y//9)) and usable(pt):
                                    yield pt
                    eligible = list(offsets())
                if not eligible:
                    raise ValueError("This area is too crowded. Reduce hostiles or choose a larger dungeon.")
                aim = anchor
                if k or j:
                    dx, dy = {"back_wall": (0, 3), "flanks": (-4 if k % 2 else 4, 0),
                              "patrol": (0, -4 if k % 2 else 4)}.get(room.get("dispersion"), (0, 0))
                    aim = (anchor[0] + dx, anchor[1] + dy)
                point = min(eligible, key=lambda p: dist(aim, p))
                positions[i, j, k] = point
                occupied.append(point)
    return positions


def validate_links(rooms, edges):
    ids = [str(r.get("id", f"room_{i+1}")) for i, r in enumerate(rooms)]
    adj = {key: set() for key in ids}
    if len(adj) != len(ids):
        raise ValueError("Room IDs must be unique.")
    for edge in edges:
        a, b = str(edge.get("from")), str(edge.get("to"))
        if a not in adj or b not in adj or a == b:
            raise ValueError("A connection has an invalid endpoint. Check the route before exporting.")
        adj[a].add(b)
        adj[b].add(a)
    visited = set()
    stack = [ids[0]]
    while stack:
        node = stack.pop()
        if node not in visited:
            visited.add(node)
            stack.extend(adj[node] - visited)
    if len(visited) != len(ids):
        missing = ", ".join(str(r.get("name", key)) for key, r in zip(ids, rooms) if key not in visited)
        raise ValueError(f"Connect these rooms to the entrance before export: {missing}")


def free_actor_spot(points, occupied):
    """Use original floor samples first, then fan out on the same tile."""
    def available(pt):
        return all(dist(pt, q) >= 1.35 for q in occupied)
    for pt in points:
        if available(pt):
            return pt
    for offset in (1.55, 3.1, 4.65, 6.2, 7.75):
        for x, y in points:
            for a in range(-int(offset/1.55), int(offset/1.55)+1):
                d = round(a * 1.55, 2)
                for dx, dy in ((offset,d), (-offset,d), (d,offset), (d,-offset)):
                    pt = (round(x+dx,2), round(y+dy,2))
                    if int(pt[0]//9) == int(x//9) and int(pt[1]//9) == int(y//9) and available(pt):
                        return pt
    raise ValueError("Too many actors in a small chamber. Add rooms or reduce the encounter count.")
