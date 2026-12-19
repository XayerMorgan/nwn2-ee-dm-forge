"""Regression checks for dungeon play and safe installer replacement."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import build_exe
from procedural_studio import generate_progressive_dungeon_plan
from session_design import MYSTERIES


def build(**params):
    return generate_progressive_dungeon_plan({
        "contiguousMap": False, "seed": 0, "topology": "branching_wings",
        "theme": "The Broken Stair", "quickBuild": True,
        **params,
    }, {"useAi": False})


class Sessions(unittest.TestCase):
    def test_paths_and_opposition(self):
        for size in range(6, 21):
            for budget in (4, 5, 12, 19, 40):
                for curve in ("boss_rush", "swarm", "progressive"):
                    with self.subTest(size=size, budget=budget, curve=curve):
                        plan = build(roomCount=size, enemyCount=budget, escalationCurve=curve, seed=size)
                        arms = [plan["rooms"][start:-2:2] for start in (1, 2)]
                        for arm in arms:
                            self.assertTrue(arm[-1]["isMiniBoss"])
                            self.assertEqual(sum(bool(r.get("isMiniBoss")) for r in arm), 1)
                            self.assertEqual(arm[-1]["encounters"][0]["role"], "Mini-Boss")
                        a, b = [sum(e["count"] for r in arm for e in r["encounters"]) for arm in arms]
                        self.assertLessEqual(abs(a-b), 1)
                        self.assertEqual(a+b, budget-1)

    def test_no_shell_uses_linked_leaders(self):
        with patch("procedural_studio.get_world_shell_blueprint",return_value=None):
            plan = build(contiguousMap=True)
        self.assertFalse(plan["contiguousMap"])
        self.assertTrue(all(r.get("isMiniBoss") for r in plan["rooms"][-4:-2]))

    def test_all_stories(self):
        for theme, story in MYSTERIES.items():
            opts = dict(theme=theme, roomCount=20, villainName="Lady Tor")
            plan = build(**opts)
            self.assertEqual(plan, build(**opts))
            self.assertEqual(plan["sessionGuide"]["earned"], story.earned)
            rooms = json.loads(json.dumps(plan))["rooms"]
            self.assertEqual(rooms[0]["npc"]["name"], story.witness)
            self.assertIn("Lady Tor", str(rooms[0]["npcs"][0]["dialogue"]))
            self.assertEqual(len({r["scene"]["readAloud"] for r in rooms}), len(rooms))
            self.assertEqual(rooms[-1]["description"], story.finale)
            self.assertNotEqual(rooms[1]["scene"], build(**opts,seed=567)["rooms"][1]["scene"])

    def test_cast_and_custom_preserved(self):
        plan = build(dramatisPersonae=[{"name":"Jan", "roomIndex":1, "greeting":"My own words"}])
        npc = plan["rooms"][0]["npc"]
        self.assertEqual((npc["name"],npc["dialogue"]["greeting"]), ("Jan","My own words"))
        self.assertNotIn("Pell",str(plan["sessionGuide"]))
        self.assertNotIn("sessionGuide", build(worldKind="city"))
        self.assertNotIn("Pell",str(build(quickBuild=False)["sessionGuide"]))


class Release(unittest.TestCase):
    def test_no_loss_on_failure_and_scoped_retirement(self):
        with tempfile.TemporaryDirectory() as root:
            folder = Path(root)
            dist = folder / "dist"
            dist.mkdir()
            previous = dist / "NWN2_EE_DM_Forge_Setup_5.2.0.exe"
            other = dist / "NWN2_Toolset.exe"
            new = folder / "NWN2_EE_DM_Forge_Setup_5.3.0.exe"
            previous.write_bytes(b"old")
            other.write_bytes(b"other")
            with patch.object(build_exe,"DIST_DIR",dist):
                new.write_bytes(b"")
                with self.assertRaises(RuntimeError):
                    build_exe.publish_build(new, True)
                self.assertEqual(previous.read_bytes(),b"old")
                new.write_bytes(b"new")
                self.assertEqual(build_exe.publish_build(new,True).read_bytes(),b"new")
                self.assertFalse(previous.exists())
                self.assertEqual(other.read_bytes(),b"other")
                self.assertFalse(list(dist.glob("*.tmp")))
