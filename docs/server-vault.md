# Server Vault Mode (`servervault`)

## What is the Server Vault?
Your **Server Vault** (`Documents\Neverwinter Nights 2\servervault\`) stores `.bic` character files for **hosted multiplayer servers and persistent worlds (PWs)** where the server host owns and enforces character files.

## Step-by-Step: Editing a Server Vault Character
1. **Important:** Make sure the player is **logged off** your NWN2 server (or stop the server cleanly) before editing their `.bic` file so the server does not overwrite your edits when saving.
2. Click the **Server** tab in the left sidebar (`Character Vaults`).
3. Select the character `.bic` file you want to edit.
4. Apply any DM adjustments:
   - Award **XP** or **Gold** for completed quests or events.
   - Perform a **Full Class Respec** if a player wants to rebuild their class without losing their level progress or gear.
   - Grant custom quest rewards from the **Inventory & Armory** browser.
   - Fix stuck alignments, voices, or appearance glitches.
5. Click **Inscribe to Vault** to write the updated `.bic` file (a timestamped backup is automatically saved to `backups/` first).
6. Have the player log back in — all changes take effect immediately.

## Note on Player Subfolders
Some dedicated NWN2 servers organize `servervault` into per-player-account subfolders (`servervault\<PlayerName>\hero.bic`). Top-level `.bic` files in `servervault\` appear directly in the **Server** tab; for nested account folders, you can temporarily copy the `.bic` into `localvault\`, edit it, and copy it back.
