# Procedural Studio & Image-to-Room-Graph Import Guide

## 1. How the Image-to-Room-Graph Scanner Works
When you click **🖼 Import Map Image** in the **Procedural Studio**, NWN2 EE DM Forge analyzes your uploaded `.png`, `.jpg`, `.webp`, or `.bmp` image using connected-component region detection:

1. Converts your image to high-contrast grayscale and downsamples it to an `80 × 60` analysis grid.
2. Automatically detects whether your rooms are **bright shapes on a dark background** or **dark shapes on a white background**.
3. Finds every distinct, separated room blob (keeping up to the **12 largest rooms**), calculates each room's exact `(X, Y)` centroid, maps them onto safe NWN2:EE walkable coordinates, and connects nearest-neighbor rooms into a 100% connected dungeon graph.
4. Displays your original image as a **translucent underlay** on the 2D Map Maker canvas so you can drag, add, connect, or lock rooms right over your map!

---

## 2. Optimal Image Specs (For Maximum Detection Accuracy)

| Setting | Recommended Value | Why |
|---|---|---|
| **Aspect Ratio** | **`16:9` (Landscape)** — e.g. `1280×720` or `1600×900` *(or `4:3`, e.g. `1200×900`)* | Matches the 2D Map Maker canvas and NWN2 area proportions cleanly. Avoid `9:16` tall vertical images (they compress horizontally). |
| **Visual Style** | **Flat 2D top-down architectural schematic** | Pure overhead silhouette gives crisp centroids. Avoid isometric or 3D perspective angles. |
| **Contrast** | **Solid white/bright rooms on pure black background** (or solid black rooms on pure white) | Clean high contrast lets Pillow isolate every room cleanly without merging rooms together. |
| **Room Separation** | **Clear dark wall gaps between rooms** (do not draw thick filled corridors that merge rooms into one single blob) | Separate blobs = separate detected rooms; DM Forge automatically connects them with corridors & secret doors! |
| **Room Count** | **5 to 12 distinct rooms** | Best pacing for NWN2 areas and zero overlapping labels. |
| **Avoid** | **NO text labels, NO gridlines, NO furniture clutter, NO parchment texture/stains** | Text and clutter break connected-component detection. |

---

## 3. Ready-to-Use Nano Banana / AI Image Generator Prompts

Copy and paste any of these prompts directly into **Nano Banana** (or Midjourney / DALL-E / Flux) to generate a map image that imports cleanly into **NWN2 EE DM Forge**:

### Prompt A — Classic Multi-Room Dungeon (`16:9` Landscape)
> `Clean flat 2D top-down architectural dungeon floorplan schematic, 16:9 landscape aspect ratio. Pure solid pitch-black background (#000000) with 8 distinct, separate pure-white (#FFFFFF) geometric room shapes (rectangles, octagons, and one large circular boss chamber on the right) evenly spaced with wide black gaps between every room. Minimalist high-contrast vector silhouette style. Strictly NO corridors touching rooms, NO text, NO numbers, NO grid lines, NO furniture, NO shading, NO parchment texture, NO borders.`

### Prompt B — City District / Settlement Layout (`16:9` Landscape)
> `Clean flat 2D top-down fantasy town district schematic, 16:9 landscape aspect ratio. Pure solid pitch-black background (#000000) with 9 distinct, separate pure-white (#FFFFFF) building and plaza footprints (one large central square market plaza surrounded by smaller rectangular taverns, temple, barracks, and keep halls) with clear black street gaps separating every shape. High-contrast minimalist vector mask. Strictly NO text, NO labels, NO trees, NO grid, NO shading, NO decorative borders.`

### Prompt C — Multi-Wing Fortress / Boss Lair (`4:3` Landscape)
> `Clean flat 2D top-down fantasy fortress layout mask, 4:3 aspect ratio. Pure solid white background (#FFFFFF) with 7 distinct, separate solid pitch-black (#000000) room shapes arranged symmetrically (gatehouse at bottom-left, flanking guard wings, central hall, hidden vault alcove, and grand boss throne chamber at top-right) with clean white space separating every room. Minimalist architectural silhouette. Strictly NO text, NO icons, NO grid lines, NO furniture, NO texture.`

---

## 4. After Importing Your Image
- Use **`⊞ Auto-Tidy`** if you want to snap rooms to an evenly spaced non-overlapping grid.
- Use the **Creation Palette** (`✋ Select / Drag`, `+ Add Room`, `🔗 Connect Corridor`, `✦ Secret Door`, `✕ Delete Room`) to fine-tune the layout right over your image underlay.
- Click any room to customize **Placeables**, **Creature Factions / Behaviors / Spawning Rules**, and **✦ AI Generate Dialogue** (`.dlg`).
- Click **⚔ Export Playable NWN2 Module** to generate the complete NWN2:EE module under `modules/`.
