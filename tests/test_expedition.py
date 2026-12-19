"""Balance and narrative invariants for the offline wizard and quick adventures."""
import itertools
import unittest

from dungeon_design import suggested_foes
from gff import parse_gff
from procedural_studio import _build_clean_module_jrl_bytes, generate_progressive_dungeon_plan
from session_design import MYSTERIES, WARDENS


def forge(**params):
    return generate_progressive_dungeon_plan({
        "partySize": 4, "autoFoes": True, "roomCount": 8, "seed": 410,
        "contiguousMap": False, "topology": "branching_wings", "quickBuild": True,
        "theme": "The Broken Stair", **params,
    }, {"useAi": False})


class ExpeditionTests(unittest.TestCase):
    def test_party_budget(self):
        for n, size, curve in itertools.product(range(3,21),range(1,7),
                                                 ("boss_rush","swarm","progressive")):
            with self.subTest(n=n, size=size, curve=curve):
                level = 1 if size==1 else 30 if size==6 else 8
                plan=forge(roomCount=n, partySize=size, escalationCurve=curve, targetLevel=level)
                rooms=plan["rooms"]
                self.assertEqual(plan["placedHostiles"],suggested_foes(n,size,curve))
                self.assertTrue(4 <= plan["placedHostiles"] <= 40)
                self.assertTrue(all(1 <= e["cr"] <= 30 and 1 <= e["count"] <= 6
                                    for room in rooms for e in room["encounters"]))
                if size==1:
                    self.assertEqual(rooms[-1]["encounters"][0]["cr"],1)
                self.assertEqual(rooms[0]["traps"],[])
                self.assertEqual(rooms[-1]["traps"],[])
                if n>=4:
                    self.assertFalse(rooms[-2]["traps"])
                if n>=6:
                    a,b=[rooms[i:-2:2] for i in (1,2)]
                    self.assertLessEqual(abs(sum(bool(r["traps"]) for r in a) -
                                             sum(bool(r["traps"]) for r in b)),1)
                    for arm in (a,b):
                        counts=[sum(e["count"] for e in r["encounters"]) for r in arm]
                        self.assertLessEqual(max(counts)-min(counts),1)

    def test_manual_controls_and_clamps(self):
        self.assertEqual(forge(roomCount=3)["placedHostiles"],5)
        self.assertEqual(forge()["placedHostiles"],20)
        self.assertEqual(forge(partySize=12)["partySize"],6)
        p=forge(partySize=-3, autoFoes=False, enemyCount=39, includeTraps=False)
        self.assertEqual(p["partySize"],1)
        self.assertEqual(p["placedHostiles"],39)
        self.assertFalse(any(r["traps"] for r in p["rooms"]))

    def test_trails_and_journal(self):
        for title in MYSTERIES:
            for size in (3,4,5,6,8,20):
                plan=forge(theme=title,roomCount=size)
                stops=[r for r in plan["rooms"] if r["scene"].get("proof")]
                self.assertEqual(len(stops),2 if size >=5 else 0)
                guide=plan["sessionGuide"]
                self.assertEqual("reunion" in guide,size>=5)
                self.assertTrue(guide["cost"])
                journal=parse_gff(_build_clean_module_jrl_bytes(plan)).root
                text=" ".join(e.get("Text").substrings[0][1] for e in journal.get("Categories")[0].get("EntryList"))
                self.assertIn(MYSTERIES[title].villain,text)
                self.assertNotIn("Vanguard Captain",text)
                if size >= 6:
                    for name in WARDENS[title]:
                        self.assertIn(name,text)
                    self.assertNotEqual(stops[0]["gridY"],stops[1]["gridY"])
                    self.assertIn("Either wing",text)

    def test_authored_content_protected(self):
        p=forge(dramatisPersonae=[{"roomIndex":1,"name":"Tor","greeting":"Hold the road."}])
        self.assertNotIn("reunion",p["sessionGuide"])
        self.assertEqual(p["rooms"][0]["npc"]["dialogue"]["greeting"],"Hold the road.")
        self.assertFalse(any(r["scene"].get("proof") for r in p["rooms"]))
