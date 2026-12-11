# Item Crafter Studio (Module 2 — `.uti` Forge)

## What is the Item Crafter?
The **Item Crafter Studio** lets you design completely custom Neverwinter Nights 2: Enhanced Edition items (`.uti`) — from flaming longswords and glowing shields to enchanted rings, amulets, and armor — previewing real in-game 3D weapon/shield models live, then injecting them straight into any character's backpack.

## Step-by-Step: Forging & Equipping a Custom Item
1. **Select a Target Character** in the left sidebar (from **Local**, **DM**, **Server**, or **Saves** — works on both Player Characters and Story Companions).
2. Click **Item Crafter** in the top navigation bar.
3. **Pick a Base Item Type** (27 NWN2 EE base items: Longsword, Greatsword, Bastard Sword, Katana, Shortsword, Rapier, Scimitar, Dagger, Battleaxe, Greataxe, Warhammer, Mace, Halberd, Longbow, Heavy Crossbow, Tower/Heavy/Light Shield, Full Plate, Studded Leather, Helmet, Ring, Amulet, Cloak, Boots, Belt, Gloves).
4. **Customize Visuals in Live 3D:**
   - For modular weapons, use the **`◀ / ▶`** steppers under the 3D viewport to mix-and-match **Blade / Part 1**, **Hilt / Guard 2**, and **Pommel 3**.
   - Drag to rotate 360° and scroll to zoom.
   - Use the **Primary Metal**, **Accent / Trim**, and **Grip / Gem** color pickers to tint the item live.
   - *(Note: Rings, amulets, and body armor are icon-only in NWN2 `.uti` files and preview on the Live Item Tooltip Card below the viewport.)*
5. **Customize Name, Lore, Gold Value & Icon:**
   - Give your item a custom Name, Lore/Description, Gold Value, Stack Qty, and Icon ID.
6. **Add Enchantments (`PropertiesList`):**
   - Choose from **17 verified NWN2 EE enchantment types**: Enhancement Bonus (`+1` to `+10`), Attack Bonus, Elemental/Divine/Magic Damage (`1d4` to `2d8`), **Keen**, **Vampiric Regeneration**, **Massive Criticals**, **Mighty**, **Visual Weapon Glow** (Fire, Cold, Electrical, Acid, Holy, Evil, Sonic), AC Bonus, Ability Score Bonuses, Saving Throw Bonuses, Regeneration, Spell Resistance, **Haste**, **Freedom of Movement**, **True Seeing**, and **Darkvision**.
   - Click **+ Add Enchantment to Item** (and click `✕` on any pill in the tooltip preview to remove it).
7. **Send to Your Character or Save to Library:**
   - Click **⚔ Send to [Hero]'s Backpack** — automatically backs up your `.bic` or Saved Game `resgff.zip` (and syncs both `player.bic` and `playerlist.ifo` for saves!) and injects the forged item directly into your character's inventory.
   - Click **Save to Library** to store a reusable `.uti` blueprint in `custom_items/` for future characters or NWN2 Toolset modules.
