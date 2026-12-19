"""Offline scene direction for the DM. Only dialogue and descriptions enter the module."""
from random import Random
from typing import NamedTuple


class Mystery(NamedTuple):
    plate: int
    villain: str
    lair: str
    opening: str
    witness: str
    confession: str
    clue: str
    tell: str
    finale: str
    hard: str
    earned: str


MYSTERIES = {
    "The Bells of Hollowmere": Mystery(
        0, "Cantor Leth", "The Tongueless Bell", "The bell has no tongue. It tolls the instant you step beneath the arch. Somewhere below, a child answers.",
        "Brother Lio", "I took the tongue out myself. My daughter still sings through it. She died in spring.",
        "A parish register lists the living among the dead. The last name is still wet.",
        "The choir steals a voice each time the bell tolls. Get the singers to speak their own names.",
        "A hundred mouths open in perfect silence. The missing bronze tongue swings from the sacred seal.",
        "Take the seal by force", "Read the true names. The choir breaks rank to answer, and the seal falls free."),
    "Crypt of the Sunless King": Mystery(
        1, "King Orsenn", "The Last Hour", "Frost rims the steps. A procession of bare footprints climbs out of the tomb and stops at your feet.",
        "Sexton Torren", "The keeper is alive. I heard her counting the hours with a nail against the lid.",
        "The old coronation oath ends with a promise to release every servant at dawn.",
        "The king can hear his oath even in death. Make him keep it before you offer him the crown.",
        "Above the empty bier, a crown turns slowly in the air. Beneath the stone, a nail taps once.",
        "Shatter the crown to free the keeper", "Recite the oath. The king kneels, gives up his crown and lifts the lid himself."),
    "The Cinder Covenant": Mystery(
        2, "Tithekeeper Vey", "The Furnace Ledger", "Fine black snow drifts up from the kiln. Each flake bears a tiny thumbprint before it curls away.",
        "Clerk Arven", "I kept the ledger. Every name I struck out bought us another winter of heat.",
        "A receipt for one winter of coal bears the signatures of six children.",
        "Read the accounts aloud. The furnace must return any payment made without consent.",
        "An obsidian book lies open in the heat. The names inside it writhe like trapped minnows.",
        "Steal the ledger and seal the gates", "Contest the debt. The furnace gives back the lost voices as it goes cold."),
    "Dwarven Hold of Greywatch": Mystery(
        2, "Marshal Karr", "The Chain Gallery", "Three hammer blows sound from the deep. Two answer from behind the wall. Dust sifts from the mortar.",
        "Delver Bram", "That's my father on the anvil. When the raiders gave him iron for chains, he forged keys inside the links.",
        "A chain link splits neatly into a key. The smith has stamped the same crest on every lock.",
        "Three blows to call the prisoners. Two to let them know you have the keys.",
        "The last smith raises his hammer. Along the gallery, a line of chained hands rises with him.",
        "Cut a path to the smith", "Sound the reply. The prisoners turn their keys together and take the hold from within."),
    "The Broken Stair": Mystery(
        3, "Ferryman Voss", "The Hand Above the Falls", "A wet rope trails up the broken stair. Three sharp tugs come from the far end. Then a fourth, very faint.",
        "Ropekeeper Pell", "Four went down. I cut them loose when the ledge gave way. Every night since, someone ties the rope back on.",
        "A survey slate shows a second stair beneath the falls. Four sets of initials mark the landing.",
        "The relic holds the crossing in place. Tie off both ends before you lift it, or the stair goes with it.",
        "Across a gulf of blue spray, four lamps flare. A stone hand opens around the stolen relic.",
        "Seize the relic before the crossing falls", "Anchor both ropes. All four cross with the relic. One carries the knife Pell lost that night."),
}

class Trail(NamedTuple):
    first: tuple[str, str]
    second: tuple[str, str]
    reunion: str
    cost: str


TRAILS = {
    "The Bells of Hollowmere": Trail(
        ("Lio’s tuning fork", "Strike the fork against stone. A child hums the note the choir cannot sing."),
        ("A baptism ribbon", "The name stitched inside belongs to Lio’s daughter. Her voice is holding the choir together."),
        "Strike the fork and call her by name. She finishes the tune on her own. Lio hears her say goodbye.",
        "The seal comes away in your hand. In Hollowmere every bell falls silent, even the small one above Lio’s door."),
    "Crypt of the Sunless King": Trail(
        ("An ivory nail", "The tapping follows the old royal cipher. The keeper is asking you to wait for sunrise."),
        ("The eastern mirror", "A thumb-sized mirror bears a diagram of a shaft that carries the first light of dawn."),
        "Turn the light onto the nail. The keeper opens the coffin from inside and leads the king into his first sunrise in centuries.",
        "The keeper crawls free. A thin gold band tightens around her wrist. She asks how long until the next coronation."),
    "The Cinder Covenant": Trail(
        ("The first receipt", "Under the soot is a promise to heat the orphanage for as long as the furnace burns."),
        ("The banked coal", "Behind a wall sits a winter’s supply of ordinary fuel. Each sack is marked for sale."),
        "Burn the receipt and release the coal. By morning the children are drawing faces in the steam on the windows.",
        "The gates close and the book is yours. Across the city, six little chimneys stop smoking."),
    "Dwarven Hold of Greywatch": Trail(
        ("The hollow rivet", "A hidden punch fits the rivets in every chain, including the iron collar on the smith."),
        ("The apprentice’s mark", "A reversed maker’s mark identifies the guards who were once the smith’s apprentices."),
        "Show the mark and pass the punch down the line. The apprentices open the gates. No one leaves in chains.",
        "The smith walks out between you. At the gate he stops, still listening for two answering blows."),
    "The Broken Stair": Trail(
        ("A cut rope", "One end was cut cleanly. The other was spliced back together with red thread from Pell’s coat."),
        ("The fourth lamp", "There is a name under the soot on the fourth lamp. It belongs to Pell’s missing sister, Ina."),
        "Light Ina’s lamp and send the mended rope across. Ina puts the knife in Pell’s palm. ‘This time you hold the line.’",
        "The hand closes as the relic comes loose. The crossing drops into the spray. On the far bank a fourth lamp is still burning."),
}


WARDENS = {
    "The Bells of Hollowmere": ("Alto Maris", "Brother Cadren"),
    "Crypt of the Sunless King": ("Ivory Marshal", "Mirror Knight"),
    "The Cinder Covenant": ("Collector Eska", "Factor Oren"),
    "Dwarven Hold of Greywatch": ("Rivetmaster Durn", "Sergeant Velka"),
    "The Broken Stair": ("Rigger Kess", "Lamplighter Noll"),
}


def place_trail(plan, story):
    """Two optional discoveries, one per wing or at two distinct depths."""
    trail = TRAILS.get(plan.get("theme"))
    rooms = plan["rooms"]
    if not trail or story is CUSTOM:
        return
    guide = plan["sessionGuide"]
    guide["cost"] = trail.cost
    if len(rooms) < 5:
        return
    stops = [r for r in rooms if r.get("isMiniBoss")]
    if len(stops) != 2:
        stops = [rooms[1], rooms[-3]]
    if any("scene" not in r or r.get("locked") for r in stops):
        return
    guide["reunion"] = trail.reunion
    for room, (title, clue), name in zip(stops, (trail.first, trail.second), WARDENS[plan["theme"]]):
        if room.get("isMiniBoss"):
            for enemy in room["encounters"]:
                if enemy.get("role") == "Mini-Boss":
                    enemy["name"] = name
                elif enemy.get("role") == "Guard":
                    enemy["name"] = name.split()[-1] + "'s Guard"
            for item in room["loot"]:
                if "Signet" in item["name"]:
                    item["name"] = f"{name.split()[-1]}'s Signet +{item['enhancement']}"
        room["scene"].update(proof=title, discovery=clue)
        room["scene"]["direction"] += " A close search here can change the ending."


CUSTOM = Mystery(
    3, "", "", "A boot print cuts through the dust. The heel points in. Every other track leads out.",
    "", "", "A discarded order carries the same mark as the seal on the inner door.",
    "Ask who signed the order and what it would cost the guards to disobey.",
    "On the threshold lies a white strip of cloth. Someone inside is asking for terms.",
    "Press the attack", "Show the orders. Give the opposition a reason to stand down and a safe route out.")

# Entries are safe for the player view. Directions and discoveries are kept separate.
CHAMBERS = {
    "prison": ("A tin cup rattles along the bars. The hand holding it has gone quite still.",
               "Ask whose name the captives refuse to say."),
    "shrine": ("A trail of candle wax winds uphill toward the altar. One wick burns under water.",
               "Offer a glimpse of the last supplicant to anyone who leaves something of value."),
    "trap_corridor": ("A row of boot soles has been nailed to the wall. Each is scorched down the middle.",
                      "Let the party test the crossing from cover. Reward a careful approach."),
    "armory": ("Every blade in the rack has been wrapped in linen. Fresh blood seeps through one of the knots.",
               "An old uniform might buy one exchange with the sentries. Ask who wears it."),
    "library": ("Loose pages drift through the stacks. Someone has cut a neat little window in every map.",
                "Lay two maps together to expose the missing destination."),
    "wizard_lab": ("Inside a stoppered bottle, a sliver of lightning flashes in time with your pulse.",
                   "A careful hand can bottle a flash to distract the next patrol."),
    "combat_arena": ("A chalk circle divides the floor. On the far side, a wooden sword lies broken in half.",
                     "Offer single combat. The witnesses will honor the result if the party does."),
    "treasure_vault": ("The lock hangs open. A line of silver coins runs from the chest to a dark crack in the floor.",
                       "Allow a rest here. Ask who keeps watch while the others divide the spoils."),
}

DETAILS = (
    "A warm palm print fades from the stone.", "You smell crushed mint beneath the smoke.",
    "A spider spins a thread of copper.", "A boot scrapes twice, then falls silent.",
    "A drop of water hangs motionless at eye level.", "Dust gathers in the shape of a hand.",
    "A wet cloak hangs from a bent nail.", "A coin rolls in a slow circle.",
    "The air tastes of salt.", "Something small burrows into the mortar.",
    "A crow feather drifts past your shoulder.", "A child's wooden horse rocks on its own.",
    "A low whistle rises through the floor.", "A single white flower grows in the ash.",
    "A line of ants carries tiny scraps of gold.", "The shadows turn a heartbeat late.",
    "A snapped arrow quivers in the wall.", "Someone whispers the last word you spoke.",
)

EVIDENCE = (
    "A guard traded a watch shift for safe passage. Use the countersign to get a hearing.",
    "A supply list records twice as many rations as there are guards. Ask who else is being fed.",
    "The wax on a sealed letter is soft. Someone close by is still giving orders.",
    "A chalk tally ends in a question mark. One sentry has already deserted.",
    "A fresh seal hides an older signature. Both hands belong to the same scribe.",
    "Someone has been paying the sentries in clipped silver. Show them the shavings.",
    "A medical kit holds a second set of orders for the watch. The dates disagree.",
    "A wounded runner has hidden a brass whistle. One blast calls a truce.",
    "A ledger lists a bribe beside a familiar name. Let the party decide whom to trust.",
    "Candle stubs mark a trail to the quartermaster’s hiding place. The last one is warm.",
    "A dropped letter promises safe passage to anyone who carries a white cloth.",
    "The sentries have been drawing lots to stand the last watch. Someone has weighted the stones.",
    "A scrap of sleeve matches the colors of a supposed ally. Ask the party who noticed.",
    "A prisoner scratched the watch signal into a buckle. A knock and a pause mean all clear.",
    "A torn page names the next person to be taken. Give the party a chance to warn them.",
    "A guard has hidden a packed bag. Offer an escort out in exchange for testimony.",
    "A runner left a map marked with the hour the watch changes. Let the party choose when to move.",
    "A fresh grave bears the commander's insignia. Someone has been wearing a dead officer's colors.",
)


def prepare_session(plan, *, preset, authored, enriched):
    rooms = plan["rooms"]
    story = MYSTERIES.get(plan.get("theme"), CUSTOM) if preset and not authored and not enriched else CUSTOM
    plan["sessionGuide"] = dict(plate=story.plate, hard=story.hard, earned=story.earned)
    rng = Random(plan["seed"] ^ 0x5CED)
    details = rng.sample(DETAILS, len(DETAILS))
    evidence = rng.sample(EVIDENCE, len(EVIDENCE))
    seen = set()
    for i, room in enumerate(rooms):
        if room.get("locked"):
            continue
        kind = room["archetype"]
        line, direction = CHAMBERS.get(kind, ("A loose stone shifts underfoot.", "Ask who made the last mark here."))
        discovery = evidence[i % len(evidence)]
        if i == 0:
            line, direction, discovery = story.opening, "Ask each player what would bring them back alive.", story.clue
        elif i == len(rooms) - 1:
            line, direction = story.finale, "Give the opposition one demand before initiative."
        else:
            detail = details[i-1]
            if kind in seen:
                line, direction = detail, "Invite the party to connect this detail to an earlier discovery."
            else:
                line = f"{line} {detail}"
            seen.add(kind)
            if kind == "treasure_vault":
                discovery = story.tell
        room["scene"] = dict(readAloud=line, direction=direction, discovery=discovery)
        if not enriched and not authored:
            room["description"] = line

    place_trail(plan, story)
    if story is CUSTOM:
        return
    rooms[-1]["name"] = story.lair
    boss = rooms[-1]["encounters"][0]["name"]
    for i, room in enumerate(rooms):
        for actor in room.get("npcs") or []:
            if i == 0:
                actor["name"] = story.witness
            greeting = story.confession if i == 0 else story.tell if i == len(rooms)-2 else story.clue
            actor["dialogue"] = {
                "greeting": greeting,
                "choices": [
                    {"player": "Who stands between us and the truth?", "npc": f"{boss}. Ask what happened here before you draw steel."},
                    {"player": "What have you kept from the others?", "npc": story.clue if i == 0 else story.tell if greeting != story.tell else "I had the answer all along. I was afraid to use it."},
                ],
            }
        if room.get("npcs"):
            room["npc"] = room["npcs"][0]
