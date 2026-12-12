# Creature Creator & NPC Tuner (Module 3 — `.utc` Forge)

## What is the Creature Tuner?
The **Creature Creator & NPC Tuner** lets you clone and customize any of the **493 real Neverwinter Nights 2 EE creature & NPC blueprints** (Base, *Mask of the Betrayer*, and *Storm of Zehir*) — or load and tune existing `.utc` files inside your modules — then save them directly into `modules/<your-module>/` (such as `modules/Fighting Arena/`) or your personal `custom_creatures/` bestiary library.

## Step-by-Step: Creating or Tuning a Creature / NPC
1. Click **Creature Tuner** in the top navigation bar.
2. Choose a **Blueprint Source** on the left:
   - **Bestiary:** Search all 493 NWN2 EE monsters & NPCs (e.g., *Balor*, *Red Dragon*, *Lich*, *Orc Chief*, *Skeleton*, *Fell Troll*, *Clay Golem*) and sort by CR or Name.
   - **Module:** Browse and edit existing `.utc` NPCs inside any module folder under `modules/`.
   - **My Bestiary:** Load reusable custom `.utc` creatures saved in `custom_creatures/`.
3. **Preview in Live 3D:** Rotate and zoom the creature's actual NWN2 EE `.mdb` model (works for both monster models and playable humanoid NPCs).
4. **Quick Encounter / Boss Scaler:** Click any one-click preset (`Minion CR 1`, `Veteran CR 5`, `Champion CR 10`, `Arena Boss CR 15`, `Epic Raid Boss CR 20`) to tune CR, Class Level, Max HP, Natural AC, BAB, Attributes, and Model Scale instantly.
5. **Fine-Tune Identity, Faction, Combat & AI:**
   - Set **First/Last Name**, **TemplateResRef** (max 16 chars), **Tag**, **Faction** (*Hostile*, *Commoner*, *Merchant*, *Defender*), **Conversation `.dlg`**, **Voice Set** (with live **🔊 Preview**), **Plot / Immortal / Lootable / Disarmable** flags, **Attributes**, **Saves**, **Gold Drop**, and **AI Scripts** (`nw_c2_default*`).
6. **Save & Spawn:**
   - Pick your target module (e.g. `Fighting Arena`) in the top-right dropdown and click **⚔ Save .utc to Module** (automatically backs up any overwritten `.utc` first!).
   - Copy the ready-to-use **NWScript Spawn** line (`CreateObject(OBJECT_TYPE_CREATURE, "<resref>", GetLocation(oWP));`) or place the creature directly in the NWN2 Toolset!
