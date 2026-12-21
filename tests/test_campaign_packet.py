"""Unit & torture tests for the Shareable Campaign Packet (.zip) bundler."""
import base64
import io
import json
import unittest
import zipfile

from campaign_packet import build_campaign_packet_zip

# Minimal valid 1x1 PNG
TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\x0f\x00"
    b"\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82"
)


class CampaignPacketTests(unittest.TestCase):
    def test_valid_packet_contains_all_expected_files(self):
        plan = {
            "moduleName": "Citadel of the Ashen Ledger",
            "seed": 777,
            "difficulty": 10,
            "rooms": [{"id": "r1", "name": "Entrance", "encounters": []}],
        }
        data_url = "data:image/png;base64," + base64.b64encode(TINY_PNG).decode("ascii")
        fname, zbytes = build_campaign_packet_zip(
            plan,
            session_md="# Briefing",
            session_html="<h1>Briefing</h1>",
            vtt_statblocks="HP: 90 AC: 18",
            map_png_data_url=data_url,
            app_version="5.8.0",
        )
        self.assertEqual(fname, "citadel_of_the_ashen_ledger_campaign_packet.zip")
        with zipfile.ZipFile(io.BytesIO(zbytes), "r") as zf:
            names = set(zf.namelist())
            self.assertIn("citadel_of_the_ashen_ledger/citadel_of_the_ashen_ledger.dmforge.json", names)
            self.assertIn("citadel_of_the_ashen_ledger/citadel_of_the_ashen_ledger_session_sheet.md", names)
            self.assertIn("citadel_of_the_ashen_ledger/citadel_of_the_ashen_ledger_session_sheet.html", names)
            self.assertIn("citadel_of_the_ashen_ledger/citadel_of_the_ashen_ledger_vtt_statblocks.txt", names)
            self.assertIn("citadel_of_the_ashen_ledger/citadel_of_the_ashen_ledger_dungeon_map.png", names)
            self.assertIn("citadel_of_the_ashen_ledger/README.txt", names)
            proj = json.loads(zf.read("citadel_of_the_ashen_ledger/citadel_of_the_ashen_ledger.dmforge.json"))
            self.assertEqual(proj["plan"]["seed"], 777)

    def test_hostile_names_corrupt_png_and_empty_plan(self):
        with self.assertRaises(ValueError):
            build_campaign_packet_zip({})

        plan = {
            "moduleName": "../../etc/passwd; rm -rf /",
            "seed": 1,
            "rooms": [{"id": f"r{i}", "name": f"Room {i}"} for i in range(50)],
        }
        fname, zbytes = build_campaign_packet_zip(
            plan,
            session_md="# Huge",
            map_png_data_url="data:image/png;base64,NOT_VALID_BASE64!!!",
        )
        self.assertNotIn("..", fname)
        self.assertNotIn("/", fname)
        with zipfile.ZipFile(io.BytesIO(zbytes), "r") as zf:
            for member in zf.namelist():
                self.assertNotIn("..", member)
            # Corrupt PNG should be skipped safely without crashing
            self.assertFalse(any(m.endswith(".png") for m in zf.namelist()))


if __name__ == "__main__":
    unittest.main()
