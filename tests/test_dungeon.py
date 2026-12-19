"""Run with python -m unittest discover -s tests -v. No existing game files are written."""
import itertools
import math
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from dungeon_design import ROUTES, validate_links
from gff import parse_gff
from nwn2_interior_shells import _nwn2_modules_dir
from procedural_studio import generate_progressive_dungeon_plan, export_procedural_nwn2_module


def build(**options):
    return generate_progressive_dungeon_plan({"contiguousMap": False, "seed": 123, **options}, {"useAi":False})


class Plans(unittest.TestCase):
    def test_budget_and_paths(self):
        for n, target, curve, kind in itertools.product(range(3,21), (4,5,20,40),
                ("swarm","progressive","boss_rush"), ROUTES):
            with self.subTest(n=n, target=target, curve=curve, kind=kind):
                p = build(roomCount=n, enemyCount=target, escalationCurve=curve, topology=kind, seed=n+target)
                rooms = p["rooms"]
                self.assertEqual(len(rooms), n)
                self.assertEqual(len({(r["x"],r["y"]) for r in rooms}), n)
                self.assertEqual(p["topology"],kind)
                self.assertFalse(rooms[0]["encounters"])
                if n >= 4:
                    self.assertEqual(rooms[-2]["archetype"], "treasure_vault")
                    self.assertFalse(rooms[-2]["encounters"])
                self.assertEqual(rooms[-1]["encounters"][0]["role"], "Raid Boss")
                self.assertEqual(rooms[-1]["encounters"][0]["count"], 1)
                groups = [e for r in rooms for e in r["encounters"]]
                self.assertTrue(all(0 < e["count"] <= 6 for e in groups))
                self.assertEqual(sum(e["count"] for e in groups),target)
                validate_links(rooms, [e for e in p["edges"] if e["type"] != "secret"])
                pairs = {frozenset((e["from"],e["to"])) for e in p["edges"]}
                self.assertEqual(len(pairs),len(p["edges"]))
                self.assertEqual(sum(rooms[-1]["id"] in pair for pair in pairs),1)
                self.assertLessEqual(max(sum(r["id"] in pair for pair in pairs) for r in rooms),4)

    def test_repeatability(self):
        for seed in (0, 123, "sable"):
            opts = dict(seed=seed, storyHooks="Free the captive and recover the crown.", targetLevel=27)
            original = build(**opts)
            self.assertEqual(original,build(**opts))
            self.assertEqual(original["difficulty"],27)
        p = build(villainName="Lady Tor", stockSupplyChest=False)
        self.assertFalse(p["rooms"][0]["loot"])
        self.assertIn("Lady Tor", str(p["rooms"][0]["npc"]["dialogue"]))

    def test_preflight(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            p = build()
            p["edges"] = []
            with self.assertRaisesRegex(ValueError, "Connect"):
                export_procedural_nwn2_module(root,root/"backups",p)
            self.assertFalse((root/"modules").exists())
        with patch("procedural_studio.get_world_shell_blueprint", return_value=None):
            p = build(contiguousMap=True)
            self.assertFalse(p["contiguousMap"])
            self.assertIn("layoutWarning",p)


@unittest.skipUnless(_nwn2_modules_dir(), "NWN2 area archives not installed")
class InstalledGameExport(unittest.TestCase):
    def check_module(self, p):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            result = export_procedural_nwn2_module(root,root/"backups",p)
            folder = Path(result["modulePath"])
            ifo = parse_gff((folder/"module.IFO").read_bytes()).root
            areas = [a.get("Area_Name") for a in ifo.get("Mod_Area_list")]
            self.assertEqual(len(areas), 1 if p["contiguousMap"] else len(p["rooms"]))
            self.assertEqual(len(areas),result["areas"])
            entry = (ifo.get("Mod_Entry_X"),ifo.get("Mod_Entry_Y"))
            tags = {}
            links = []
            count = 0
            ratings = []
            for area in areas:
                git = parse_gff((folder/(area+".GIT")).read_bytes()).root
                for wp in git.get("WaypointList"):
                    tags[wp.get("Tag")] = area
                for door in git.get("Door List"):
                    if door.get("LinkedTo"):
                        links.append((area,door.get("LinkedTo")))
                placed = set()
                for cr in git.get("Creature List"):
                    pt = (cr.get("XPosition"),cr.get("YPosition"))
                    self.assertNotIn(pt,placed)
                    placed.add(pt)
                    if cr.get("FactionID") == 7:
                        count += 1
                        ratings.append(int(cr.get("ChallengeRating")))
                        if p["contiguousMap"]:
                            self.assertGreaterEqual(math.dist(entry,pt),22)
                            self.assertIn([int(v//9) for v in pt],p["realFloorplan"]["floorTiles"])
                        else:
                            self.assertNotEqual(area,areas[0])
                            if len(areas) >= 4:
                                self.assertNotEqual(area,areas[-2])
            self.assertEqual(count,p["requestedHostiles"])
            expected = [e["cr"] for r in p["rooms"] for e in r["encounters"] for _ in range(e["count"])]
            self.assertCountEqual(ratings,expected)
            if not p["contiguousMap"]:
                self.assertEqual(len(links),2*len(p["edges"]))
                self.assertTrue(all(tags[target] != src for src,target in links))

    def test_single_area(self):
        for i in range(4):
            with self.subTest(shell=i):
                p=build(contiguousMap=True, seed=123, shell=str(i), roomCount=20, enemyCount=40)
                self.assertTrue(p["contiguousMap"])
                self.assertEqual(len({tuple(r["worldPos"]) for r in p["rooms"]}),20)
                self.check_module(p)

    def test_linked_areas(self):
        for n, target in ((8,20),(3,40),(6,6)):
            with self.subTest(n=n):
                self.check_module(build(roomCount=n, enemyCount=target, topology="branching_wings",
                                        partySize=1 if n==6 else 4, quickBuild=True, theme="The Broken Stair"))
