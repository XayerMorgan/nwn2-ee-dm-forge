# Saved Games Mode (`saves`)

## What is Saved Games Mode?
**Saved Games Mode** lets you edit characters **mid-playthrough** inside your actual Neverwinter Nights 2 story campaigns (*Original Campaign*, *Mask of the Betrayer*, *Storm of Zehir*) and custom modules (`Documents\Neverwinter Nights 2\saves\<save-folder>\resgff.zip`).

You can edit **both**:
- Your **Player Character** (`player.bic` — automatically synced with `playerlist.ifo`!)
- Every **Story Companion** in your roster (`khelgar.ros`, `neeshka.ros`, `elanee.ros`, `casavir.ros`, `qara.ros`, `sand.ros`, `bishop.ros`, `ammon_jerro.ros`, `grobnar.ros`, `shandra.ros`, `zhjaeve.ros`, etc.)

## Step-by-Step: Editing a Saved Game
1. **Save your game in NWN2 EE** (and either exit to the Main Menu or remember to reload that save after editing).
2. Click the **Saves** tab in the left sidebar (`Character Vaults`).
3. Use the **Saved Game / Module** dropdown to pick your save (sorted newest-first by date/time, showing the save name and current area/module).
4. Click your **Player** card or any **Companion** card to open them in the Character Forge.
5. Edit **Level/XP, Gold, Attributes, Alignment, Race/Appearance, Voice, Class Respec, or Inventory**.
6. Click **Inscribe to Vault** (or **Respec** / **+ Add to Backpack**).
   - **Automatic Sync:** When editing `player.bic`, DM Forge automatically updates **both** `player.bic` and `playerlist.ifo` (`Mod_PlayerList[0]`) inside `resgff.zip` so NWN2 loads your changes cleanly.
   - **Full Save Backup:** Before touching `resgff.zip`, DM Forge saves a full timestamped copy to `backups/save__...__resgff.zip`.
7. Reload that saved game inside NWN2 EE!

## How Leveling & Full Class Respec Work in Saved Games
- **Adding Levels:** Set the **Target Level (via XP)** slider and save. When you reload the save in-game, the glowing **Level Up** button will appear so you pick feats, skills, and spells safely.
- **Full Class Respec:** Resets your character (or companion) to **Level 1** of your chosen base class while **preserving all XP, Gold, Gear, Race & Appearance**, and automatically resets `MClassLevUpIn = 0` and `StartingPackage` to prevent crashes. Reload the save in NWN2 EE and click **Level Up** to rebuild every level cleanly!
- **Clone to Local Vault (`⧉`):** Click the duplicate icon on any Saved Game player or companion to export a copy of them into `localvault\` as a standalone `.bic`!
