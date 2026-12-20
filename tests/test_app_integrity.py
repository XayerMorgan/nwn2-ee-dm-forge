"""App integrity, version sync, static asset, and edge-case regression tests."""
from pathlib import Path
import re
import unittest

import server
from procedural_studio import generate_progressive_dungeon_plan

ROOT = Path(__file__).resolve().parent.parent
STATIC = ROOT / "static"


class AppIntegrityTests(unittest.TestCase):
    def test_visible_version_synced_across_app_docs(self):
        ver = server.APP_VERSION
        self.assertRegex(ver, r"^\d+\.\d+\.\d+$", "APP_VERSION must be semver X.Y.Z")

        index_html = (STATIC / "index.html").read_text(encoding="utf-8")
        self.assertIn(f">v{ver}<", index_html, "static/index.html version badge out of sync with server.APP_VERSION")

        help_html = (STATIC / "help.html").read_text(encoding="utf-8")
        self.assertIn(f"v{ver}", help_html, "static/help.html out of sync with server.APP_VERSION")

        readme = (ROOT / "README.md").read_text(encoding="utf-8")
        self.assertIn(ver, readme, "README.md out of sync with server.APP_VERSION")

    def test_no_broken_local_asset_references(self):
        pattern = re.compile(r"""assets/[A-Za-z0-9_./-]+\.(?:png|jpg|jpeg|webp|svg|mp3|ogg|wav)""")
        missing = []
        for fname in ("index.html", "reference.html", "forge.css", "session.css", "styles.css", "crafter.js"):
            text = (STATIC / fname).read_text(encoding="utf-8")
            for rel in sorted(set(pattern.findall(text))):
                if not (STATIC / rel).exists():
                    missing.append(f"{fname} -> {rel}")
        self.assertEqual(missing, [], f"Broken static asset references found: {missing}")

    def test_edge_case_dungeon_plans_resilient(self):
        edge_cases = [
            dict(storyHooks="", roomCount=3, enemyCount=5, targetLevel=1, seed=1),
            dict(storyHooks="A" * 8000, roomCount=12, enemyCount=30, targetLevel=30, seed="huge-story"),
            dict(storyHooks="Special chars: <>&\"' — café naïve", roomCount=6, enemyCount=12, targetLevel=8, seed=999),
        ]
        for opts in edge_cases:
            with self.subTest(seed=opts["seed"], lvl=opts["targetLevel"]):
                plan = generate_progressive_dungeon_plan({"contiguousMap": True, **opts}, {"useAi": False})
                self.assertGreaterEqual(len(plan.get("rooms", [])), 3)
                self.assertEqual(plan["rooms"][0].get("encounters", []), [])
                self.assertIn("difficulty", plan)


if __name__ == "__main__":
    unittest.main()
