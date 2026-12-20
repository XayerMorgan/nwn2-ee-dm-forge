/* NWN2 EE DM Forge — 100% Local Offline Audio Engine (Professor Charlie Voice Cues + RPG SFX + Citadel Ambient Music) */

(function () {
  const STORAGE_KEY = "dmForgeAudioPrefs_v1";
  const VOICE_FILES = {
    welcome: "assets/audio/dm_welcome.mp3",
    stage1: "assets/audio/dm_stage1.mp3",
    stage2: "assets/audio/dm_stage2.mp3",
    stage3: "assets/audio/dm_stage3.mp3",
    stage4: "assets/audio/dm_stage4.mp3",
    export_done: "assets/audio/dm_export_done.mp3",
  };
  const SFX_FILES = {
    dice: "assets/audio/sfx_dice.mp3",
    click: "assets/audio/sfx_click.mp3",
    parchment: "assets/audio/sfx_parchment.mp3",
    fanfare: "assets/audio/sfx_fanfare.mp3",
  };
  const MUSIC_FILE = "assets/audio/bgm_citadel.mp3";

  const defaults = {
    muted: false,
    voiceEnabled: false,
    sfxEnabled: false,
    musicEnabled: false,
    masterVolume: 0.78,
    musicVolume: 0.24,
  };

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return { ...defaults, ...JSON.parse(raw) };
    } catch (_) {}
    return { ...defaults };
  }

  const prefs = loadPrefs();
  let activeVoice = null;
  let bgmAudio = null;
  let welcomePlayed = false;
  const playedStageCues = new Set();

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch (_) {}
  }

  function ensureBgm() {
    if (!bgmAudio) {
      bgmAudio = new Audio(MUSIC_FILE);
      bgmAudio.loop = true;
    }
    bgmAudio.volume = Math.max(0, Math.min(1, prefs.musicVolume * prefs.masterVolume));
    return bgmAudio;
  }

  function syncAudioUi() {
    const voiceBtn = document.getElementById("headerVoiceToggleBtn");
    if (voiceBtn) {
      const on = prefs.voiceEnabled && !prefs.muted;
      voiceBtn.classList.toggle("active", on);
      voiceBtn.setAttribute("aria-pressed", String(on));
    }
    const musicBtn = document.getElementById("headerMusicToggleBtn");
    if (musicBtn) {
      const on = prefs.musicEnabled && !prefs.muted;
      musicBtn.classList.toggle("active", on);
      musicBtn.setAttribute("aria-pressed", String(on));
    }
    const sfxBtn = document.getElementById("headerSfxToggleBtn");
    if (sfxBtn) {
      const on = prefs.sfxEnabled && !prefs.muted;
      sfxBtn.classList.toggle("active", on);
      sfxBtn.setAttribute("aria-pressed", String(on));
    }
    const muteBtn = document.getElementById("headerAudioToggleBtn");
    if (muteBtn) {
      muteBtn.textContent = prefs.muted ? "🔇" : "🔊";
      muteBtn.classList.toggle("muted", prefs.muted);
      muteBtn.setAttribute("aria-pressed", String(prefs.muted));
    }
    const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = Boolean(val); };
    setChk("audioVoiceToggle", prefs.voiceEnabled);
    setChk("audioSfxToggle", prefs.sfxEnabled);
    setChk("audioMusicToggle", prefs.musicEnabled);
    const volPct = String(Math.round(prefs.masterVolume * 100));
    const mv = document.getElementById("audioMasterVol");
    if (mv) mv.value = volPct;
    const hmv = document.getElementById("headerMasterVol");
    if (hmv) hmv.value = volPct;
    const bv = document.getElementById("audioMusicVol");
    if (bv) bv.value = String(Math.round(prefs.musicVolume * 100));
  }

  function applyMusicState() {
    const bgm = ensureBgm();
    if (prefs.musicEnabled && !prefs.muted) {
      bgm.volume = Math.max(0, Math.min(1, prefs.musicVolume * prefs.masterVolume));
      bgm.play().catch(() => {});
    } else {
      try { bgm.pause(); } catch (_) {}
    }
  }

  function playVoice(key, opts = {}) {
    if (prefs.muted || !prefs.voiceEnabled) return;
    if (opts && opts.once) {
      if (playedStageCues.has(key)) return;
      playedStageCues.add(key);
    }
    const src = VOICE_FILES[key];
    if (!src) return;
    if (activeVoice) {
      try { activeVoice.pause(); activeVoice.currentTime = 0; } catch (_) {}
    }
    const a = new Audio(src);
    a.volume = Math.max(0, Math.min(1, prefs.masterVolume));
    activeVoice = a;
    a.play().catch(() => {});
  }

  // Short, offline cues. One bus keeps the mute control effective mid-note.
  let context, cueBus;
  const clips=new Set();
  const chords = {
    lead: [392,587.33,783.99],
    alarm: [196,146.83,98],
    reunion: [293.66,440,587.33,739.99,880]
  };
  function playChord(notes) {
    if (!window.AudioContext) return;
    try {
      if (!context) {
        context=new AudioContext();
        cueBus=context.createGain();
        cueBus.connect(context.destination);
      }
      if (context.state==="suspended") context.resume().catch(()=>{});
      cueBus.gain.value=Math.min(1,Math.max(0,prefs.masterVolume));
      notes.forEach((pitch,i)=>{
        const start=context.currentTime+.115*i;
        const tone=context.createOscillator(),env=context.createGain();
        tone.type="sine";
        tone.frequency.value=pitch;
        env.gain.setValueAtTime(0,start);
        env.gain.linearRampToValueAtTime(.115,start+.016);
        env.gain.exponentialRampToValueAtTime(.0001,start+.72);
        tone.connect(env).connect(cueBus);
        tone.onended=()=>{tone.disconnect();env.disconnect();};
        tone.start(start);
        tone.stop(start+.74);
      });
    } catch { /* Audio can be unavailable on a remote desktop. */ }
  }

  function playSfx(key) {
    if (prefs.muted || !prefs.sfxEnabled) return;
    if (Object.hasOwn(chords,key)) return playChord(chords[key]);
    const src = SFX_FILES[key];
    if (!src) return;
    const a = new Audio(src);
    a.volume = Math.max(0, Math.min(1, prefs.masterVolume * 0.72));
    clips.add(a);
    a.onended=a.onerror=()=>clips.delete(a);
    a.play().catch(() => clips.delete(a));
  }

  function setPref(key, val) {
    prefs[key] = val;
    if (prefs.muted || !prefs.sfxEnabled) {
      for (const a of clips) a.pause();
      clips.clear();
      if (cueBus) cueBus.gain.value=0;
    }
    if (prefs.muted && activeVoice) activeVoice.pause();
    savePrefs();
    applyMusicState();
    syncAudioUi();
  }

  function bindAudioUi() {
    syncAudioUi();

    document.getElementById("headerVoiceToggleBtn")?.addEventListener("click", () => {
      if (prefs.muted) prefs.muted = false;
      const next = !prefs.voiceEnabled;
      if (!next && activeVoice) {
        try { activeVoice.pause(); activeVoice.currentTime = 0; } catch (_) {}
      }
      setPref("voiceEnabled", next);
      playSfx("click");
    });

    document.getElementById("headerMusicToggleBtn")?.addEventListener("click", () => {
      if (prefs.muted) prefs.muted = false;
      setPref("musicEnabled", !prefs.musicEnabled);
      playSfx("click");
    });

    document.getElementById("headerSfxToggleBtn")?.addEventListener("click", () => {
      if (prefs.muted) prefs.muted = false;
      const next = !prefs.sfxEnabled;
      setPref("sfxEnabled", next);
      if (next) playSfx("click");
    });

    document.getElementById("headerAudioToggleBtn")?.addEventListener("click", () => {
      const nextMuted = !prefs.muted;
      if (nextMuted && activeVoice) {
        try { activeVoice.pause(); activeVoice.currentTime = 0; } catch (_) {}
      }
      setPref("muted", nextMuted);
      if (!nextMuted) playSfx("click");
    });

    document.getElementById("audioVoiceToggle")?.addEventListener("change", (e) => setPref("voiceEnabled", e.target.checked));
    document.getElementById("audioSfxToggle")?.addEventListener("change", (e) => setPref("sfxEnabled", e.target.checked));
    document.getElementById("audioMusicToggle")?.addEventListener("change", (e) => setPref("musicEnabled", e.target.checked));
    document.getElementById("audioMasterVol")?.addEventListener("input", (e) => setPref("masterVolume", Number(e.target.value) / 100));
    document.getElementById("headerMasterVol")?.addEventListener("input", (e) => {
      if (prefs.muted && Number(e.target.value) > 0) prefs.muted = false;
      setPref("masterVolume", Number(e.target.value) / 100);
    });
    document.getElementById("audioMusicVol")?.addEventListener("input", (e) => setPref("musicVolume", Number(e.target.value) / 100));

    document.getElementById("testCharlieVoiceBtn")?.addEventListener("click", () => {
      if (prefs.muted) setPref("muted", false);
      playVoice("welcome");
    });
    document.getElementById("testDiceSfxBtn")?.addEventListener("click", () => {
      if (prefs.muted) setPref("muted", false);
      playSfx("dice");
    });

    // Subtle global UI SFX for Home Launcher tiles, Dice buttons & Stage navigation
    document.addEventListener("click", (e) => {
      if (e.target.closest(".got-tile[data-module]")) {
        playSfx("click");
      } else if (e.target.closest(".cast-gen-dlg, #procRerollSeedBtn, #procRerollMapBtn")) {
        playSfx("dice");
      }
    });

    // Play Professor Charlie's welcome greeting on first interaction if enabled
    const onFirstClick = () => {
      if (!welcomePlayed && !prefs.muted && prefs.voiceEnabled) {
        welcomePlayed = true;
        if (!document.getElementById("homeLauncherStage")?.classList.contains("hidden")) {
          playVoice("welcome");
        }
      }
      if (prefs.musicEnabled && !prefs.muted) applyMusicState();
      document.removeEventListener("pointerdown", onFirstClick);
    };
    document.addEventListener("pointerdown", onFirstClick, { once: true });
  }

  window.ForgeAudio = {
    playVoice,
    playSfx,
    setPref,
    prefs,
    syncAudioUi,
  };

  window.addEventListener("DOMContentLoaded", bindAudioUi);
})();
