(() => {
  'use strict';

  const DATA_ROOT = 'Base Files/Data/';
  const LEGACY_SAVE_KEY = 'baba-wasm-save-v1';
  const SLOTS_KEY = 'baba-wasm-slots-v2';
  const SETTINGS_KEY = 'baba-wasm-settings-v1';
  const NUM_SAVE_SLOTS = 3;
  const BABA_FONT_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-?!,':;&%()/+*<>_\"|";
  const BABA_FONT_MAP = Object.fromEntries([...BABA_FONT_CHARS].map((c, i) => [c, i]));

  const SCRIPT_FILES = [
    'load.lua', 'syntax.lua', 'clears.lua', 'map.lua', 'movement.lua',
    'blocks.lua', 'rules.lua', 'tools.lua', 'features.lua', 'undo.lua',
    'values.lua', 'constants.lua', 'effects.lua', 'convert.lua',
    'dynamictiling.lua', 'conditions.lua', 'changes.lua', 'colours.lua',
    'metadata.lua', 'menu.lua', 'update.lua', 'ending.lua', 'mapcursor.lua',
    'letterunits.lua', 'vision.lua', 'utf_decoder.lua', 'modsupport.lua',
    'Editor/editor.lua', 'Editor/editor_constants.lua',
    'Editor/editor_menudata.lua', 'Editor/editor_objectlist.lua',
    'Editor/editor_objectlist_func.lua', 'Editor/editor_undo.lua',
    'Editor/editor_tutorial.lua', 'Editor/Tutorials/tutodata.lua',
    'debug.lua',
  ];

  const PLAYABLE_WORLDS = [
    { id: 'baba', label: 'BABA IS YOU' },
    { id: 'new_adv', label: 'NEW ADVENTURES' },
    { id: 'museum', label: 'MUSEUM' },
  ];

  function normPath(path) {
    return String(path || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\//, '');
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function parseIni(text) {
    const out = { '': {} };
    let section = '';
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.trimEnd();
      if (!line || line.startsWith(';') || line.startsWith('#')) continue;
      if (line.startsWith('[') && line.endsWith(']')) {
        section = line.slice(1, -1);
        if (!out[section]) out[section] = {};
      } else {
        const eq = line.indexOf('=');
        if (eq >= 0) out[section][line.slice(0, eq)] = line.slice(eq + 1);
      }
    }
    return out;
  }

  function readStorageJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeStorageJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {}
  }

  class DataStore {
    constructor(bundle) {
      this.files = {};
      this.current = {};
      this.memory = { settings: {} };
      this.activeSlot = 0;
      this.slots = [{}, {}, {}];
      this.syncSaveFromStorage(true);
      for (const [path, text] of Object.entries(bundle.texts || {})) {
        this.files[normPath(path)] = parseIni(text);
      }
    }

    get saveData() {
      return this.slots[this.activeSlot] || (this.slots[this.activeSlot] = {});
    }

    set saveData(val) {
      this.slots[this.activeSlot] = val && typeof val === 'object' ? val : {};
    }

    persistSlots() {
      writeStorageJson(SLOTS_KEY, { activeSlot: this.activeSlot, slots: this.slots });
    }

    setSlot(slotIndex) {
      this.syncSaveFromStorage();
      this.activeSlot = ((slotIndex % NUM_SAVE_SLOTS) + NUM_SAVE_SLOTS) % NUM_SAVE_SLOTS;
      this.persistSlots();
    }

    eraseSlot(slotIndex = this.activeSlot) {
      this.syncSaveFromStorage();
      const idx = ((slotIndex % NUM_SAVE_SLOTS) + NUM_SAVE_SLOTS) % NUM_SAVE_SLOTS;
      this.slots[idx] = {};
      this.persistSlots();
    }

    hasProgress(slotIndex = this.activeSlot, worldId = null) {
      const slot = this.slots[slotIndex] || {};
      const groups = worldId ? [worldId, `${worldId}_visited`, `${worldId}_bonus`] : Object.keys(slot);
      for (const g of groups) {
        const entry = slot[g];
        if (!entry || typeof entry !== 'object') continue;
        for (const [k, v] of Object.entries(entry)) {
          if (k === 'last_world') continue;
          if (Number(v) > 0) return true;
        }
      }
      return false;
    }

    setFile(kind, path) {
      const normalized = normPath(path);
      this.current[kind] = normalized;
      if (!this.files[normalized]) this.files[normalized] = parseIni('');
    }

    read(kind, group, item) {
      const g = String(group || '');
      const k = String(item || '');
      if (kind === 'save') {
        const val = this.saveData[g]?.[k];
        return val == null ? '' : String(val);
      }
      if (kind === 'settings') {
        const val = this.memory.settings[g]?.[k];
        return val == null ? '' : String(val);
      }
      const file = this.files[this.current[kind] || ''] || {};
      const val = file[g]?.[k];
      return val == null ? '' : String(val);
    }

    syncSaveFromStorage(updateActiveSlot = false) {
      try {
        const raw = localStorage.getItem(SLOTS_KEY);
        if (!raw) {
          if (updateActiveSlot) this.activeSlot = 0;
          this.slots = [{}, {}, {}];
          const legacyRaw = localStorage.getItem(LEGACY_SAVE_KEY);
          if (legacyRaw) {
            const legacy = JSON.parse(legacyRaw);
            if (legacy && typeof legacy === 'object' && !Array.isArray(legacy) && Object.keys(legacy).length > 0) {
              this.slots[0] = legacy;
              this.persistSlots();
            }
          }
          return;
        }
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.slots)) {
          if (updateActiveSlot) {
            this.activeSlot = clamp(Number(parsed.activeSlot) || 0, 0, NUM_SAVE_SLOTS - 1);
          }
          this.slots = Array.from({ length: NUM_SAVE_SLOTS }, (_, i) =>
            (parsed.slots[i] && typeof parsed.slots[i] === 'object') ? parsed.slots[i] : {}
          );
        }
      } catch (_) {
        // Keep in-memory slots when localStorage is blocked or unavailable.
      }
    }

    store(kind, group, item, value) {
      const g = String(group || '');
      const k = String(item || '');
      const v = String(value ?? '');
      if (kind === 'save') {
        this.syncSaveFromStorage();
        if (!this.saveData[g]) this.saveData[g] = {};
        this.saveData[g][k] = v;
        this.persistSlots();
        return;
      }
      if (kind === 'settings') {
        if (!this.memory.settings[g]) this.memory.settings[g] = {};
        this.memory.settings[g][k] = v;
        return;
      }
      const path = this.current[kind] || '';
      if (!this.files[path]) this.files[path] = parseIni('');
      if (!this.files[path][g]) this.files[path][g] = {};
      this.files[path][g][k] = v;
    }

    deleteSaveGroup(group) {
      const g = String(group || '');
      this.syncSaveFromStorage();
      if (Object.prototype.hasOwnProperty.call(this.saveData, g)) {
        delete this.saveData[g];
        this.persistSlots();
      }
    }
  }

  class BabaRuntime {
    constructor(canvas, statusEl, bundle) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.statusEl = statusEl;
      this.bundle = bundle;
      this.store = new DataStore(bundle);

      this.objects = new Map();
      this.nextFixed = 10;
      this.images = new Map();
      this.tinted = new Map();
      this.paletteCache = new Map();
      this.specialCache = new Map();

      this.palette = null;
      this.paletteWidth = 7;
      this.paletteHeight = 5;
      this.paletteName = 'default.png';
      this.paletteRoot = true;
      this.palettePath = '';
      this.paletteReady = false;

      this.backcolour = [0, 4];
      this.backcolourDim = false;
      this.levelRotation = 0;

      this.keysDown = new Set();
      this.world = 'baba';
      this.level = '0level';
      this.width = 35;
      this.height = 20;
      this.tile = 24;
      this.screenW = 854;
      this.screenH = 480;
      this.xoffset = 0;
      this.yoffset = 0;
      this.tick = 0;
      this.autoTimer = 0;
      this.levelBonusCount = 0;
      this.events = [];
      this.classSprites = {};
      this.errorCount = 0;
      this.started = false;
      this.bootSeq = 0;
      this.transitioning = false;
      this.transition = null;
      this.transitionMask = null;
      this.titleVisible = true;

      this.pauseOpen = false;
      this.pauseSubmenu = null;
      this.pauseIndex = 0;
      this.pauseItems = [];
      this.restartConfirm = false;
      this.restartConfirmIndex = 0;
      this.titleSubmenu = null;
      this.titleSubIndex = 0;
      this.titleEraseConfirm = false;
      this.titleEraseIndex = 0;
      this.levelIntro = null;
      this.endingOverlay = null;
      this.fontCache = new Map();
      this.visionActive = false;
      this.visionTargetX = 0;
      this.visionTargetY = 0;
      this.visionTargetDir = 0;

      const prefs = readStorageJson(SETTINGS_KEY, {});
      this.musicEnabled = prefs.musicEnabled !== false;
      this.disableRestartPrompt = !!prefs.disableRestartPrompt;
      this.heldAction = null;
      this.holdTimerMs = 0;
      this.holdRepeating = false;
      this.music = null;
      this.musicName = '';
      this.pendingMusic = null;
      this.canPlayOgg = (() => {
        try {
          const probe = document.createElement('audio');
          return !!(probe.canPlayType && probe.canPlayType('audio/ogg; codecs="vorbis"'));
        } catch (_) {
          return false;
        }
      })();

      this.tilemap = this.makeTilemap(35, 20);
      this.parentMapCache = {};
      this.mapData = null;
      this.mapMode = false;
      this.mapCursor = null;
      this.mapCursorPos = null;
      this.mapCursorPosByLevel = new Map();
      this.previousPuzzle = null;
      this.specials = [];
      this.controlSpecialGroups = [];
      this.worldParticleSpots = [];
      this.particleType = '';
      this.levelImages = [];

      this.rootSpriteFiles = new Set(this.bundle.spriteFiles?.root || []);
      this.worldSpriteFiles = {};
      this.rootMusicFiles = new Set(this.bundle.musicFiles?.root || []);
      this.worldMusicFiles = {};
      this.tileToClass = {};
      for (const [cls, meta] of Object.entries(this.bundle.tiles || {})) {
        this.tileToClass[meta.tile.join(',')] = cls;
      }
    }

    log(...args) { console.log('[baba]', ...args); }
    setStatus(text) { if (this.statusEl) this.statusEl.textContent = text || ''; }

    reportLuaError(err, where) {
      this.errorCount++;
      console.error('[baba:lua]', where, err);
      if (this.errorCount <= 8) {
        this.setStatus(`Lua error in ${where}: ${err?.message || err}`);
      }
    }

    makeTilemap(w, h) {
      const makeLayer = () => {
        const cells = new Uint8Array(w * h).fill(255);
        return {
          cells,
          get_x(self, x, y) {
            if (typeof self === 'number') { y = x; x = self; }
            const ix = Math.floor(x);
            const iy = Math.floor(y);
            return (ix < 0 || iy < 0 || ix >= w || iy >= h) ? 255 : cells[iy * w + ix];
          },
          set(self, x, y, a) {
            if (typeof self === 'number') { a = y; y = x; x = self; }
            const ix = Math.floor(x);
            const iy = Math.floor(y);
            if (ix >= 0 && iy >= 0 && ix < w && iy < h) cells[iy * w + ix] = a & 255;
          },
        };
      };
      const layers = [makeLayer(), makeLayer(), makeLayer(), makeLayer()];
      return { '-1': layers[0], 0: layers[1], 1: layers[2], 2: layers[3], layers };
    }

    makeObject(className) {
      const cls = String(className || 'error');
      const meta = this.bundle.tiles[cls] || null;
      const fixed = this.nextFixed++;
      const values = {};
      const strings = {};
      const flags = {};
      for (let i = 0; i < 80; i++) {
        values[i] = 0;
        flags[i] = false;
      }
      for (let i = 0; i < 40; i++) strings[i] = '';

      values[1] = meta?.type || 0;
      values[2] = meta?.tiling ?? -1;
      values[5] = 3;
      values[14] = meta?.layer || 10;
      values[20] = -1;
      strings[0] = meta?.name?.replace(/^text_/, '') || cls;
      strings[1] = meta?.unittype || 'object';
      strings[2] = meta?.name || cls;

      const obj = {
        fixed,
        className: cls,
        values,
        strings,
        flags,
        x: 0,
        y: 0,
        scaleX: 1,
        scaleY: 1,
        direction: 0,
        layer: values[14],
        visible: true,
        sprite: this.classSprites[cls] || meta?.sprite || meta?.name || cls,
        root: meta?.root !== false,
        colour: meta?.colour ? [...meta.colour] : [0, 3],
        frame: 0,
        animspeed: 1,
        system: false,
        dead: false,
        pixel: false,
        positioned: false,
      };
      this.objects.set(fixed, obj);
      return obj;
    }

    makeSystemObject(className) {
      const obj = this.makeObject(className);
      obj.system = true;
      obj.visible = false;
      return obj;
    }

    obj(id) {
      return this.objects.get(Number(id)) || null;
    }

    removeObject(id) {
      const obj = this.obj(id);
      if (obj) {
        obj.dead = true;
        obj.values[0] = 0;
        this.objects.delete(obj.fixed);
      }
    }

    exposeLuaApi() {
      const g = this.lua.global;
      const R = this;

      const call = (name, ...args) => {
        try {
          const result = g.call('__safecall', name, ...args);
          if (result && result[0] === false) {
            throw new Error(result[1] || `Lua error in ${name}`);
          }
          return result && result.length > 1 ? result[1] : undefined;
        } catch (err) {
          R.reportLuaError(err, name);
          return undefined;
        }
      };
      this.callLua = call;

      g.set('mmf', { newObject: (id) => R.obj(id) });
      g.set('TileMap', { new: () => R.tilemap });

      const api = {
        MF_alert: (...args) => R.log(...args),
        MF_debug: (...args) => R.log(...args),
        MF_log: () => {},
        MF_resetlog: () => {},
        MF_savelog: () => {},

        MF_create: (cls) => R.makeObject(cls).fixed,
        MF_emptycreate: (cls, x, y) => {
          const o = R.makeObject(cls);
          o.values[3] = x || 0;
          o.values[4] = y || 0;
          o.x = R.xoffset + (o.values[3] + 0.5) * R.tile;
          o.y = R.yoffset + (o.values[4] + 0.5) * R.tile;
          o.positioned = true;
          return o.fixed;
        },
        MF_specialcreate: (cls) => {
          const o = R.makeObject(cls);
          o.pixel = true;
          return o.fixed;
        },
        MF_effectcreate: (cls) => {
          const o = R.makeObject(cls);
          o.pixel = true;
          return o.fixed;
        },
        MF_remove: (id) => R.removeObject(id),
        MF_cleanremove: (id) => {
          const o = R.obj(id);
          const name = o?.strings?.[2] || o?.strings?.[0] || '';
          R.removeObject(id);
          return name;
        },
        MF_cleanspecialremove: (id) => {
          R.removeObject(id);
          return '';
        },
        MF_specialremove: (id) => R.removeObject(id),
        MF_findfixed: (id) => (R.obj(id) ? Number(id) : null),
        MF_findunit_fixed: (id) => !!R.obj(id),
        MF_getfixed: (id) => {
          if (!id) return null;
          for (const o of R.objects.values()) {
            if (!o.system && !o.dead && o.values[20] === id) return o.fixed;
          }
          return null;
        },
        MF_getunits: () => [...R.objects.values()].filter((o) => !o.system && !o.dead).map((o) => o.fixed),
        MF_totalunitcount: () => {
          let count = 0;
          for (const o of R.objects.values()) {
            if (!o.system && !o.dead) count++;
          }
          return count;
        },
        MF_getlist_system: () => [],
        MF_getlist_unit: (name) => {
          const filter = String(name || '');
          const list = [];
          for (const o of R.objects.values()) {
            if (o.system || o.dead) continue;
            if (!filter || o.strings[0] === filter || o.strings[2] === filter) list.push(o.fixed);
          }
          return list;
        },
        MF_getlist_special: () => [],
        MF_getlistlevel: () => [],
        MF_findpaths: () => [],
        MF_findgates: () => [],
        MF_findlevelunit: () => [],
        MF_findpath_id: () => null,
        MF_findspecial: () => [],
        MF_finddecor: () => null,
        MF_cleandecors: () => {},

        MF_update: () => {
          const steps = [
            'doupdate', 'smallclear', 'code', 'fallblock',
            'doupdate', 'code', 'conversion', 'fallblock',
            'doupdate', 'code', 'levelblock', 'block',
            'dolevelconversions', 'doupdate', 'smallclear', 'code',
            'findplayer', 'effectblock', 'diceblock', 'newundo',
          ];
          for (const step of steps) call(step);
        },
        MF_win: () => R.queueEvent('win'),
        MF_restart: (immediate) => R.queueEvent(immediate ? 'restart_instant' : 'restart'),
        MF_end: () => R.queueEvent('end'),
        MF_end_single: () => R.queueEvent('end'),
        MF_done_single: () => R.queueEvent('allisdone'),
        MF_allisdone: () => R.queueEvent('allisdone'),
        MF_intro: () => {},
        MF_levelconversion: () => R.queueEvent('levelconversion'),
        MF_credits: () => {},

        MF_animframe: (id, frame) => { const o = R.obj(id); if (o) o.frame = frame; },
        MF_setframe: (id, frame) => { const o = R.obj(id); if (o) o.frame = frame; },
        MF_getframe: (id) => { const o = R.obj(id); return [o?.frame || 0, 0]; },
        MF_setbank: () => {},
        MF_setanim: () => {},
        MF_setanimspeed: (id, speed) => { const o = R.obj(id); if (o) o.animspeed = speed; },
        MF_changesprite: (id, sprite, root) => {
          const o = R.obj(id);
          if (!o) return;
          o.sprite = sprite;
          o.root = !!root;
          R.classSprites[o.className] = sprite;
        },
        MF_restoredefaults: (id, name, root) => {
          const o = R.obj(id);
          if (!o) return;
          o.sprite = name;
          o.root = !!root;
          R.classSprites[o.className] = name;
        },
        MF_defaultsprite: () => {},
        MF_loadsprite: () => {},
        MF_loadsprite_special: () => {},
        MF_findsprite: (file, root) => {
          const f = String(file || '');
          if (root) return R.rootSpriteFiles.has(f);
          const wf = R.worldSpriteFiles[R.world] || (R.worldSpriteFiles[R.world] = new Set(R.bundle.spriteFiles?.[R.world] || []));
          return wf.has(f) || R.rootSpriteFiles.has(f);
        },

        MF_setcolour: (id, x, y) => {
          const o = R.obj(id);
          if (o) o.colour = [Number(x) || 0, Number(y) || 0];
        },
        MF_setcolourfromstring: (id, str) => {
          const parts = String(str || '').split(',');
          const o = R.obj(id);
          if (o) o.colour = [Number(parts[0]) || 0, Number(parts[1]) || 0];
        },
        MF_defaultcolour: (id) => {
          const o = R.obj(id);
          if (o) o.colour = [0, 3];
        },
        MF_setdepthcolour: (id, x, y) => {
          const o = R.obj(id);
          if (o) o.colour = [Number(x) || 0, Number(y) || 0];
        },
        MF_backcolour: (x, y) => {
          R.backcolour = [Number(x) || 0, Number(y) || 0];
          R.backcolourDim = false;
        },
        MF_backcolour_dim: (x, y) => {
          R.backcolour = [Number(x) || 0, Number(y) || 0];
          R.backcolourDim = true;
        },
        MF_setbackcolour: () => {},
        MF_getpalettedata: () => [R.paletteName, R.paletteRoot ? 1 : 0],
        MF_getpalettename: () => R.paletteName.replace(/\.png$/i, ''),
        MF_loadpalette: () => {},
        MF_updatelevelcolour: () => {},
        MF_updatelevelcolours: () => {},

        MF_scrollroom: () => {},
        MF_setroomoffset: () => {},
        MF_resetobjectpos: () => {
          for (const o of R.objects.values()) {
            if (o.system || o.dead) continue;
            o.scaleX = 1;
            o.scaleY = 1;
            o.positioned = false;
            o.strings[5] = '';
            o.strings[8] = '';
            o.flags[20] = false;
          }
        },
        MF_levelrotation: (angle) => { R.levelRotation = Number(angle) || 0; },

        MF_read: (kind, group, item) => R.store.read(kind, group, item),
        MF_store: (kind, group, item, value) => R.store.store(kind, group, item, value),
        MF_setfile: (kind, path) => R.store.setFile(kind, path),
        MF_deletesave_group: (group) => R.store.deleteSaveGroup(group),
        MF_parsestring: (str) => String(str || '').split(',').filter((x) => x.length > 0),
        MF_parsestring_equals: (str) => String(str || '').split('=').filter((x) => x.length > 0),
        MF_filelist: () => [],
        MF_dirlist: () => [],
        MF_findfile: () => false,
        MF_random: (a, b) => (b === undefined ? Math.random() * (a || 1) : a + Math.floor(Math.random() * (b - a + 1))),

        MF_keydown: (name) => R.keysDown.has(String(name)),
        MF_keyid: (id) => String(id),
        MF_mouse: () => [0, 0],
        MF_mousedown: () => false,
        MF_getkey: () => '',
        MF_setkey: () => {},
        MF_gamepadbuttonid: () => 0,
        MF_gamepadprofilename: () => '',
        MF_gamepadprofilename_string: (name) => name,
        MF_gpad_profile_raw_to_string: () => '',
        MF_gpad_profile_string_to_raw: () => 0,
        MF_gpad_raw_to_string: () => '',
        MF_gpad_string_to_raw: () => 0,
        MF_profilefound: () => null,

        MF_getversion: () => '478f',
        MF_getprint: () => '',
        MF_debugmode: () => false,

        MF_playmusic: (song, local) => R.playMusic(song, local),
        MF_musicstate: () => {},
        MF_channelvolume: () => {},
        MF_playsound: () => {},
        MF_playsound_channel: () => {},
        MF_playsound_freq: () => {},
        MF_playsound_full: () => {},
        MF_playsound_musicvolume: () => {},
        MF_playsound_repeat: () => {},
        MF_stopsound: () => {},
        MF_loadsound: () => {},
        MF_loadsound_root: () => {},
        MF_sound: () => {},

        MF_particle: () => null,
        MF_particles: () => {},
        MF_particles_for_unit: () => {},
        MF_staticparticle: () => null,
        MF_gateeffect: () => {},
        MF_removeblockeffect: () => {},

        MF_gettextwidth: (text, size) => String(text || '').length * (size || 1) * 6,
        MF_letter: () => null,
        MF_letterclear: () => {},
        MF_letterhide: () => {},
        MF_creditsletter: () => null,
        MF_creditsletterclear: () => {},
        MF_specialvisible: (id, status) => { const o = R.obj(id); if (o) o.visible = !!status; },
        MF_specialvisible_string: () => {},
        MF_visible: () => {},
        MF_backimagepos: () => {},
        MF_movebackimage: () => {},
        MF_loadbackimage: () => {},
        MF_setshader: () => {},
        MF_setshadervar: () => {},

        MF_closevision: () => {
          R.visionActive = false;
          const staleWalls = [];
          for (const o of R.objects.values()) {
            if (!o.system && !o.dead && o.values[0] === 4) staleWalls.push(o.fixed);
          }
          for (const f of staleWalls) R.removeObject(f);
        },
        MF_setupvision: () => {
          R.visionActive = true;
          const sd = R.system?.spritedata;
          if (sd) {
            R.visionTargetX = Number(sd.values[18]) || 0;
            R.visionTargetY = Number(sd.values[19]) || 0;
            R.visionTargetDir = Number(sd.values[20]) || 0;
          }
          const wallFixed = [];
          for (const o of R.objects.values()) {
            if (!o.system && !o.dead && o.values[0] !== 4 && o.values[14] > 10 && o.values[14] <= 15) {
              wallFixed.push(o.fixed);
            }
          }
          for (const f of wallFixed) {
            R.callLua('setupvision_wall', f);
          }
        },
        MF_setupvision_single: (fixed) => {
          if (R.visionActive && fixed) R.callLua('setupvision_wall', fixed);
        },
        MF_updatevision: (dir) => {
          R.visionTargetDir = ((Number(dir) || 0) % 4 + 4) % 4;
        },
        MF_updatevisionpos: (x, y) => {
          R.visionTargetX = Number(x) || 0;
          R.visionTargetY = Number(y) || 0;
        },

        MF_delete: () => {},
        MF_clearcontrolicons: () => {},
        MF_findunit_editor: () => null,
        MF_getlevelcount: () => 0,
        MF_getprofileID: () => 0,
        MF_pickobject: () => null,
        MF_removecounter: () => {},
        MF_setbuttongrid: () => {},
        MF_tutorialbackgroundfade: () => {},
        MF_buttonicon: () => null,
        MF_buttonletterclear: () => {},
        MF_disablebutton: () => {},
        MF_disablebuttons: () => {},
        MF_getbutton: () => [],
        MF_getbuttongroup: () => [],
        MF_removebutton: () => {},
        MF_updatebuttonicon: () => {},
        MF_clearthumbnails: () => {},
        MF_thumbnail: () => null,
        MF_thumbnail_loadimage: () => {},
        MF_thumbnail_updatecolour: () => {},
        MF_thumbnail_updatesprite: () => {},
        MF_clearthumbnail_withowner: () => {},
        MF_visible_thumbnail: () => {},
        MF_thumbnail_tofront_hack: () => {},
        MF_addquickbar: () => {},
        MF_removequickbar: () => {},
        MF_hotbar_empty: () => {},
        MF_hotbar_lock: () => {},
        MF_setpagemenu: () => {},
        MF_getpagecount: () => 0,
        MF_menubackground: () => {},
        MF_menuselector_hack: () => {},
        MF_cursorvisible: () => {},
        MF_enabletextinput: () => {},
        MF_editormarker: () => {},
        MF_editor_enable: () => {},
        MF_loadtilemap: () => {},
        MF_pickedtile: () => 0,
        MF_movetileplacer: () => {},
        MF_showtileplacer: () => {},
        MF_currobjlist_back: () => {},
        MF_currobjlist_backdel: () => {},
        MF_updateobjlistname_hack: () => {},
        MF_updateobjlistname_byname: () => {},
        MF_positioncurrobjselector: () => {},
        MF_setobjlisttopleft: () => {},
        MF_getobjbuttonid: () => 0,
        MF_leveldata: () => {},
        MF_savelevel: () => {},
        MF_savepath: () => {},
        MF_massdir: () => {},
        MF_sublayer: (layer, x, y) => R.tilemap.layers[Number(layer) || 0]?.get_x(null, x, y) ?? 255,
        MF_setsublayer: (layer, x, y, value) => R.tilemap.layers[Number(layer) || 0]?.set(null, x, y, value),
        MF_clearborders: () => {},
        MF_limitsize: () => {},
        MF_loadcolourselector: () => {},
        MF_loadpackicon: () => {},
        MF_loop: () => {},
        MF_unfinished: () => false,
        MF_hack_movecredit: () => {},
        MF_hack_removecredit: () => {},
        MF_setart: () => {},
        MF_setnamegiving: () => {},
        MF_tutorialbackground: () => {},
        MF_bonus: (status) => {
          R.levelBonusCount = Math.max(0, R.levelBonusCount + (Number(status) > 0 ? 1 : -1));
        },
        MF_checkcustompathobject: () => false,
      };

      for (const [key, fn] of Object.entries(api)) g.set(key, fn);
    }

    luaBootstraps() {
      return `
function __set_vision_cam(x, y, dir)
  if spritedata ~= nil then
    spritedata.values[XCAMERA] = x
    spritedata.values[YCAMERA] = y
    spritedata.values[CAMDIR] = dir
  end
end

function __check_initial_3d()
  if (#units > 0) and (spritedata ~= nil) and (spritedata.values[VISION] == 0) then
    local vistest,vt2 = findallfeature(nil,"is","3d",true)
    if (vistest and #vistest > 0) or (vt2 and #vt2 > 0) then
      visionmode(1, nil, true)
    end
  end
end

function __has_playable_you()
  local y1 = getunitswitheffect("you", true)
  if (y1 ~= nil) and (#y1 > 0) then return true end
  local y2 = getunitswitheffect("you2", true)
  if (y2 ~= nil) and (#y2 > 0) then return true end
  return false
end

function __active_rules()
  local out = {}
  local seen = {}
  for _,f in ipairs(features or {}) do
    local r = f[1]
    local conds = f[2] or {}
    local tags = f[4] or {}
    local isbase = false
    for _,t in ipairs(tags) do
      if t == "base" then isbase = true break end
    end
    if r and not isbase and r[1] and r[2] and r[3] then
      local cparts = {}
      for _,c in ipairs(conds) do
        local cname = c[1]
        local cparams = c[2] or {}
        if cname then
          if #cparams > 0 then
            table.insert(cparts, tostring(cname) .. " " .. table.concat(cparams, " AND "))
          else
            table.insert(cparts, tostring(cname))
          end
        end
      end
      local lhs = tostring(r[1])
      if #cparts > 0 then
        lhs = lhs .. " " .. table.concat(cparts, " AND ")
      end
      local s = string.upper(lhs .. " " .. tostring(r[2]) .. " " .. tostring(r[3]))
      if not seen[s] then
        seen[s] = true
        table.insert(out, s)
      end
    end
  end
  return table.concat(out, "\\n")
end

function __import_level_changes()
  local changelists = tonumber(MF_read("level","tiles","changed_count")) or 1
  changelists = math.max(changelists, 1)
  local seen = {}
  for i=1,changelists do
    local id = "changed"
    if (i > 1) then id = id .. tostring(i) end
    local changestring = MF_read("level","tiles",id)
    for obj in string.gmatch(changestring, "%w+") do
      if (string.sub(obj, 1, 6) == "object") and (string.len(obj) == 9) and (tonumber(string.sub(obj, -3)) ~= nil) then
        if seen[obj] == nil then
          seen[obj] = true
          local params = {}
          local keys = {"name","image","colour","tiling","type","unittype","activecolour","root","layer","argtype","argextra","customobjects"}
          for n,key in ipairs(keys) do
            local v = MF_read("level","tiles",obj .. "_" .. key)
            if (string.len(v) > 0) then params[n] = v end
          end
          savechange(obj,params,0)
        end
      end
    end
  end
end

__objectcache = {}
local function __mirrorobjecttable(backing, limit)
  local data = {}
  local mirrored = {}
  for i=0,limit do
    data[i] = backing[i]
  end
  setmetatable(mirrored, {
    __index = function(_, key)
      return data[key]
    end,
    __newindex = function(_, key, value)
      data[key] = value
      backing[key] = value
    end
  })
  return mirrored
end

local function __mirrorobject(backing)
  local data = {}
  local mirrored = {}
  data.values = __mirrorobjecttable(backing.values, 80)
  data.strings = __mirrorobjecttable(backing.strings, 40)
  data.flags = __mirrorobjecttable(backing.flags, 80)
  local scalarkeys = {"fixed","className","x","y","scaleX","scaleY","direction","layer","visible","sprite","root","dead","frame","active","system"}
  for _,key in ipairs(scalarkeys) do
    data[key] = backing[key]
  end
  setmetatable(mirrored, {
    __index = function(_, key)
      local value = data[key]
      if (value ~= nil) then return value end
      return backing[key]
    end,
    __newindex = function(_, key, value)
      data[key] = value
      if (type(value) ~= "table") and (key ~= "values") and (key ~= "strings") and (key ~= "flags") then
        backing[key] = value
      end
    end
  })
  return mirrored
end

if (mmf ~= nil) and (type(mmf.newObject) == "function") then
  local nativenewobject = mmf.newObject
  mmf = {
    newObject = function(fixed)
      local cached = __objectcache[fixed]
      if (cached ~= nil) then return cached end
      local backing = nativenewobject(fixed)
      if (backing == nil) then return nil end
      local mirrored = __mirrorobject(backing)
      __objectcache[fixed] = mirrored
      return mirrored
    end
  }
end

if (type(clearunits) == "function") then
  local nativeclearunits = clearunits
  clearunits = function(...)
    local preserved = {}
    for fixed,unit in pairs(__objectcache) do
      if unit.system then preserved[fixed] = unit end
    end
    local result = nativeclearunits(...)
    __objectcache = preserved
    return result
  end
end

for _,fname in ipairs({"MF_remove","MF_cleanremove","MF_cleanspecialremove","MF_specialremove"}) do
  local orig = _G[fname]
  if (type(orig) == "function") then
    _G[fname] = function(fixed, ...)
      __objectcache[fixed] = nil
      return orig(fixed, ...)
    end
  end
end
`;
    }

    async loadScripts() {
      for (const file of SCRIPT_FILES) {
        const url = encodeURI(DATA_ROOT + file);
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`Failed to load ${file} (${resp.status})`);
        const source = await resp.text();
        try {
          this.lua.doStringSync(source);
        } catch (err) {
          this.reportLuaError(err, file);
          throw err;
        }
      }
    }

    setupSystemObjects() {
      this.system = {};
      const names = [
        'generaldata', 'generaldata2', 'generaldata3', 'generaldata4', 'generaldata5',
        'spritedata', 'vardata', 'editor', 'editor2', 'editor3', 'editor4',
        'editor_selector', 'editor_placer',
      ];
      for (const name of names) this.system[name] = this.makeSystemObject(name);

      const { generaldata: gd, generaldata2: gd2, generaldata3: gd3, generaldata4: gd4, generaldata5: gd5, spritedata: sd } = this.system;
      const parent = this.findParentMap(this.world, this.level) || '';
      gd.values[2] = 0;
      gd.values[8] = 1;
      gd.strings[1] = this.world;
      gd.strings[2] = this.level;
      gd.strings[4] = parent;
      gd.strings[8] = this.world;
      gd.strings[7] = 'en';
      gd.strings[5] = 'wasm';
      gd.flags[4] = false;

      gd2.values[12] = 1;
      gd2.values[22] = 1;
      gd2.values[20] = 10;

      gd3.values[4] = 50;
      gd3.values[5] = 50;
      gd3.values[6] = 150;

      gd4.values[22] = 0;

      gd5.values[15] = 0;
      gd5.values[16] = 0;
      gd5.values[17] = 0;

      sd.values[0] = 24;
      sd.values[1] = 1;
      sd.values[2] = 2;
      sd.values[8] = 24;
      sd.values[16] = 0;
      sd.values[20] = 1;
    }

    queueEvent(name) {
      if (!this.events.includes(name)) this.events.push(name);
    }

    buildControlGroups(ldfile) {
      const count = Math.min(Number(ldfile.general?.specials) || 0, 100);
      const specials = [];
      for (let i = 0; i < count; i++) {
        const data = ldfile.specials?.[`${i}data`] || '';
        const parts = data.split(',');
        if (parts[0] !== 'controls') continue;
        specials.push({
          x: Number(ldfile.specials?.[`${i}X`]) || 0,
          y: Number(ldfile.specials?.[`${i}Y`]) || 0,
          control: parts[1] || 'right',
        });
      }
      const dirs = { right: 0, up: 8, left: 16, down: 24 };
      const familyOf = (ctrl) => {
        const base = ctrl.replace(/2$/, '');
        if (dirs[base] !== undefined) return 'move';
        if (base === 'idle' || base === 'wait') return 'wait';
        if (base === 'pause') return 'menu';
        return base;
      };
      const groups = [];
      for (const sp of specials) {
        const family = familyOf(sp.control);
        let group = groups.find(
          (g) => g.family === family && g.items.some((o) => Math.abs(o.x - sp.x) <= 1 && Math.abs(o.y - sp.y) <= 1)
        );
        if (!group) {
          group = { family, items: [], minx: sp.x, maxx: sp.x, maxy: sp.y };
          groups.push(group);
        }
        group.items.push(sp);
        group.minx = Math.min(group.minx, sp.x);
        group.maxx = Math.max(group.maxx, sp.x);
        group.maxy = Math.max(group.maxy, sp.y);
      }
      return groups;
    }

    buildWorldParticleSpots(levelKey) {
      let seed = 0;
      for (const ch of String(levelKey)) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
      const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      const spots = [];
      for (let i = 0; i < 40; i++) spots.push([rnd(), rnd(), 0.25 + rnd() * 2.2]);
      return spots;
    }

    async bootLevel(world, level) {
      const seq = ++this.bootSeq;
      this.world = world;
      this.level = level;
      this.pauseOpen = false;
      this.transitioning = true;
      this.events = [];
      this.levelBonusCount = 0;
      this.levelRotation = 0;
      this.visionActive = false;
      this.backcolour = [0, 4];
      this.backcolourDim = false;
      this.setStatus(`loading ${level}…`);

      if (this.lua) this.lua.doStringSync('__objectcache = {}');
      this.objects.clear();
      this.nextFixed = 10;
      this.classSprites = {};
      this.stopMusic();

      const info = this.bundle.levels[world]?.[level];
      if (!info) throw new Error(`Missing level ${world}/${level}`);

      this.width = info.w;
      this.height = info.h;
      this.tilemap = this.makeTilemap(info.w, info.h);
      this.canvas.width = this.screenW;
      this.canvas.height = this.screenH;

      const zoom = Math.min(2, Math.min(this.screenW / (info.w * 24), this.screenH / (info.h * 24)));
      this.tile = 24 * zoom;
      this.xoffset = (this.screenW - info.w * this.tile) / 2;
      this.yoffset = (this.screenH - info.h * this.tile) / 2;
      this.resizeCanvas();

      this.store.setFile('level', `Data/Worlds/${world}/${level}.ld`);
      this.store.setFile('world', `Data/Worlds/${world}/world_data.txt`);
      this.store.setFile('lang', 'Data/Languages/lang_en.txt');

      const paletteName = this.store.read('level', 'general', 'palette') || 'default.png';
      const paletteRoot = Number(this.store.read('level', 'general', 'paletteroot') || 1) !== 0;
      await this.loadPalette(paletteName, paletteRoot, world);
      if (seq !== this.bootSeq) return;

      this.mapData = null;
      this.mapMode = false;
      this.restartConfirm = false;

      if (!this.lua) {
        const factory = new window.wasmoon.LuaFactory('web/vendor/glue.wasm');
        this.lua = await factory.createEngine({ enableProxy: true, injectObjects: false });
        if (seq !== this.bootSeq) return;
        this.exposeLuaApi();
        this.lua.doStringSync('function dofile(path) return nil end');
        await this.loadScripts();
        if (seq !== this.bootSeq) return;
        this.lua.doStringSync('if math.atan2 == nil then math.atan2 = function(y,x) return math.atan(y,x) end end');
        this.lua.doStringSync('function __safecall(name, ...) local f = _G[name]; if type(f) ~= "function" then return false, "missing function " .. tostring(name) end; return pcall(f, ...) end');
        this.lua.doStringSync(this.luaBootstraps());
      }

      this.setupSystemObjects();
      const s = this.system;
      s.generaldata2.values[12] = zoom;
      this.callLua(
        'init', 0, info.w, info.h, 12, this.xoffset, this.yoffset,
        s.generaldata.fixed, s.generaldata2.fixed, s.generaldata3.fixed,
        s.generaldata4.fixed, s.generaldata5.fixed, s.spritedata.fixed,
        s.vardata.fixed, this.screenW, this.screenH
      );
      this.callLua(
        'setupmenu',
        s.editor.fixed, s.editor2.fixed, s.editor3.fixed,
        s.editor4.fixed, s.editor_selector.fixed, s.editor_placer.fixed, true
      );
      this.callLua('worldinit');
      const parentForTree = this.findParentMap(world, level);
      if (parentForTree) {
        this.lua.doStringSync(`leveltree = {${JSON.stringify(parentForTree)}, ${JSON.stringify(level)}}; leveltree_id = {0, 0}`);
      } else {
        this.lua.doStringSync(`leveltree = {${JSON.stringify(level)}}; leveltree_id = {0}`);
      }
      this.callLua('clearunits');
      this.callLua('__import_level_changes');
      this.callLua('handleobjectchanges');
      this.callLua('createobjectpalette');

      const placements = [];
      for (let layer = 0; layer < info.layers.length; layer++) {
        for (const p of info.layers[layer]) {
          if (p.x === 0 || p.y === 0 || p.x === info.w - 1 || p.y === info.h - 1) continue;
          const cls = this.tileToClass[`${p.tx},${p.ty}`];
          if (!cls || cls === 'edge') continue;
          placements.push({ cls, x: p.x, y: p.y, d: p.d });
        }
      }

      for (const p of placements) {
        const o = this.makeObject(p.cls);
        o.values[0] = 1;
        o.values[3] = p.x;
        o.values[4] = p.y;
        o.values[5] = p.d;
        o.values[20] = -1;
        o.x = this.xoffset + (p.x + 0.5) * this.tile;
        o.y = this.yoffset + (p.y + 0.5) * this.tile;
        o.positioned = true;
        o.direction = p.d * 8;
        this.callLua('addunit', o.fixed, false, true);
      }

      this.callLua('handleobjectchanges');
      this.callLua('levelborder');
      this.callLua('setunitmap');
      this.callLua('dynamictiling');
      this.callLua('code');
      this.callLua('effectblock');
      this.callLua('__check_initial_3d');

      const music = this.store.read('level', 'general', 'music') || 'baba';
      this.playMusic(music, 0);

      this.mapData = this.readMapData();
      this.mapMode = !!this.mapData;
      if (this.mapMode) {
        if (!this.titleVisible) {
          this.store.store('save', `${world}_visited`, level, '1');
          this.store.store('save', '_meta', 'last_world', world);
        }
        if (this.mapData.convertedNodes?.length) {
          for (const conv of this.mapData.convertedNodes) {
            for (const mat of conv.mats) {
              const cls = this.bundle.nameToClass?.[mat];
              if (!cls) continue;
              const o = this.makeObject(cls);
              o.values[0] = 1;
              o.values[3] = conv.x;
              o.values[4] = conv.y;
              o.values[5] = 3;
              o.values[20] = -1;
              o.x = this.xoffset + (conv.x + 0.5) * this.tile;
              o.y = this.yoffset + (conv.y + 0.5) * this.tile;
              o.positioned = true;
              o.direction = 24;
              this.callLua('addunit', o.fixed, false, true);
            }
          }
          this.callLua('setunitmap');
          this.callLua('dynamictiling');
          this.callLua('code');
        }
        this.refreshMapUnlocks();
      }

      const ldfile = this.store.files[`Data/Worlds/${world}/${level}.ld`] || {};
      this.specials = [];
      const specialCount = Number(ldfile.general?.specials) || 0;
      for (let i = 0; i < specialCount; i++) {
        const data = ldfile.specials?.[`${i}data`] || '';
        this.specials.push({
          x: Number(ldfile.specials?.[`${i}X`]) || 0,
          y: Number(ldfile.specials?.[`${i}Y`]) || 0,
          z: Number(ldfile.specials?.[`${i}Z`]) || 0,
          data,
        });
      }
      this.controlSpecialGroups = this.buildControlGroups(ldfile);
      this.particleType = ldfile.general?.particles || '';
      this.worldParticleSpots = this.particleType === 'world' ? this.buildWorldParticleSpots(`${world}/${level}`) : [];

      this.levelImages = [];
      const imageCount = Number(ldfile.images?.total) || 0;
      for (let i = 0; i < imageCount; i++) {
        const name = ldfile.images?.[String(i)] || '';
        if (name) this.levelImages.push(name);
      }

      this.started = true;
      const selector = document.getElementById('level-select');
      if (selector) selector.value = `${this.world}/${this.level}`;
      this.transitioning = false;
      this.setStatus('');
      this.canvas.focus();
    }

    levelMeta(world, level) {
      return this.store.files[`Data/Worlds/${world}/${level}.ld`]?.general || {};
    }

    worldMeta(world) {
      return this.store.files[`Data/Worlds/${world}/world_data.txt`]?.general || {};
    }

    readSavedLevelConversions(world, mapLevel) {
      const group = this.store.saveData[`${world}_${mapLevel}_convert`];
      const map = new Map();
      if (!group) return map;
      const count = Number(group.converts) || 0;
      for (let i = 0; i < count; i++) {
        const raw = String(group[String(i)] || '');
        const parts = raw.split(',').filter((x) => x.length > 0);
        if (parts.length >= 2) {
          map.set(parts[0], parts.slice(1));
        }
      }
      return map;
    }

    readMapData() {
      const meta = this.levelMeta(this.world, this.level);
      if (Number(meta.leveltype) !== 1 || (Number(meta.levels) || 0) === 0) return null;

      const ld = this.store.files[`Data/Worlds/${this.world}/${this.level}.ld`] || {};
      const read = (sec, i, key) => ld[sec]?.[`${i}${key}`];
      const conversions = this.readSavedLevelConversions(this.world, this.level);
      const data = {
        nodes: [],
        convertedNodes: [],
        paths: [],
        selector: [Number(meta.selectorX) || 1, Number(meta.selectorY) || 1],
      };

      const levelsCount = Number(meta.levels) || 0;
      for (let i = 0; i < levelsCount; i++) {
        const file = read('levels', i, 'file');
        if (!file) continue;
        const x = Number(read('levels', i, 'X')) || 0;
        const y = Number(read('levels', i, 'Y')) || 0;
        const convMats = conversions.get(file);
        if (convMats && !convMats.includes('level')) {
          data.convertedNodes.push({ file, x, y, mats: convMats });
          continue;
        }
        data.nodes.push({
          file,
          name: String(read('levels', i, 'name') || ''),
          x,
          y,
          state: Number(read('levels', i, 'state')) || 0,
          number: Number(read('levels', i, 'number')) || 0,
          style: Number(read('levels', i, 'style')) || 0,
          colour: String(read('levels', i, 'colour') || '0,3').split(',').map(Number),
          clearcolour: String(read('levels', i, 'clearcolour') || read('levels', i, 'colour') || '0,3').split(',').map(Number),
        });
      }

      const pathsCount = Number(meta.paths) || 0;
      for (let i = 0; i < pathsCount; i++) {
        data.paths.push({
          x: Number(read('paths', i, 'X')) || 0,
          y: Number(read('paths', i, 'Y')) || 0,
          style: Number(read('paths', i, 'style')) || 0,
          dir: Number(read('paths', i, 'dir')) || 0,
          gate: Number(read('paths', i, 'gate')) || 0,
          requirement: Number(read('paths', i, 'requirement')) || 0,
        });
      }

      data.nodeAt = new Map(data.nodes.map((n) => [`${n.x},${n.y}`, n]));
      data.pathAt = new Map(data.paths.map((p) => [`${p.x},${p.y}`, p]));
      data.pathSet = new Set(data.paths.map((p) => `${p.x},${p.y}`));
      data.edges = new Map(data.nodes.map((n) => [n.file, new Set()]));
      return data;
    }

    totalWorldClears() {
      const saved = this.store.saveData[this.world] || {};
      let count = 0;
      for (const [file, val] of Object.entries(saved)) {
        if (Number(val) >= 3 && this.bundle.levels[this.world]?.[file]) {
          if (Number(this.levelMeta(this.world, file).leveltype) !== 1) count++;
        }
      }
      return count;
    }

    totalAreaClears() {
      let count = 0;
      for (const candidate of Object.keys(this.bundle.levels[this.world] || {})) {
        const meta = this.levelMeta(this.world, candidate);
        if (Number(meta.leveltype) !== 1 || (Number(meta.levels) || 0) === 0) continue;
        if (this.mapProgress(candidate) || this.completion(candidate) >= 3) count++;
      }
      return count;
    }

    totalBonuses() {
      const saved = this.store.saveData[`${this.world}_bonus`] || {};
      let count = 0;
      for (const val of Object.values(saved)) {
        if (Number(val) > 0) count++;
      }
      return count;
    }

    isGateOpen(path) {
      if (!path || path.gate <= 0 || path.requirement <= 0) return true;
      if (path.gate === 1) return this.totalWorldClears() >= path.requirement;
      if (path.gate === 2) return this.totalAreaClears() >= path.requirement;
      if (path.gate === 3) return this.totalBonuses() >= path.requirement;
      return false;
    }

    completion(file) {
      return Number(this.store.saveData[this.world]?.[file] || 0);
    }

    clearedCount(mapFile) {
      const ld = this.store.files[`Data/Worlds/${this.world}/${mapFile}.ld`] || {};
      const total = Number(ld.general?.levels) || 0;
      let cleared = 0;
      for (let i = 0; i < total; i++) {
        if (this.completion(ld.levels?.[`${i}file`]) >= 3) cleared++;
      }
      return cleared;
    }

    mapProgress(mapFile) {
      const required = Number(this.levelMeta(this.world, mapFile).unlockcount) || 0;
      return required > 0 && this.clearedCount(mapFile) >= required;
    }

    refreshMapUnlocks() {
      const data = this.mapData;
      if (!data) return;

      data.edges = new Map(data.nodes.map((n) => [n.file, new Set()]));
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const start of data.nodes) {
        const seen = new Set([`${start.x},${start.y}`]);
        const queue = [[start.x, start.y]];
        let head = 0;
        while (head < queue.length) {
          const [x, y] = queue[head++];
          for (const [dx, dy] of dirs) {
            const nx = x + dx;
            const ny = y + dy;
            const key = `${nx},${ny}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const other = data.nodeAt.get(key);
            if (other) {
              if (other !== start) data.edges.get(start.file).add(other.file);
              continue;
            }
            const pathTile = data.pathAt.get(key);
            if (pathTile && this.isGateOpen(pathTile)) queue.push([nx, ny]);
          }
        }
      }

      data.unlocked = new Set();
      for (const n of data.nodes) {
        if (n.state >= 2 || this.completion(n.file) > 0) data.unlocked.add(n.file);
      }
      let changed = true;
      while (changed) {
        changed = false;
        for (const n of data.nodes) {
          if (this.completion(n.file) >= 3 || this.mapProgress(n.file)) {
            for (const next of data.edges.get(n.file) || []) {
              if (!data.unlocked.has(next)) {
                data.unlocked.add(next);
                changed = true;
              }
            }
          }
        }
      }
      if (!data.unlocked.size && data.nodes[0]) data.unlocked.add(data.nodes[0].file);

      // Compute exact tile-by-tile walkable set (unlocked nodes + unlocked path tiles)
      data.unlockedTiles = new Set();
      for (const n of data.nodes) {
        if (data.unlocked.has(n.file)) data.unlockedTiles.add(`${n.x},${n.y}`);
      }
      const pSeen = new Set();
      const pQueue = [];
      for (const n of data.nodes) {
        if (this.completion(n.file) >= 3 || this.mapProgress(n.file)) {
          const k = `${n.x},${n.y}`;
          pSeen.add(k);
          pQueue.push([n.x, n.y]);
        }
      }
      let pHead = 0;
      while (pHead < pQueue.length) {
        const [cx, cy] = pQueue[pHead++];
        for (const [dx, dy] of dirs) {
          const nx = cx + dx;
          const ny = cy + dy;
          const key = `${nx},${ny}`;
          if (pSeen.has(key)) continue;
          pSeen.add(key);
          const pTile = data.pathAt.get(key);
          if (pTile && this.isGateOpen(pTile)) {
            data.unlockedTiles.add(key);
            pQueue.push([nx, ny]);
          }
        }
      }
      // Also allow walking on always-visible (style !== 0) open paths adjacent to unlocked nodes
      for (const p of data.paths) {
        if (p.style !== 0 && this.isGateOpen(p)) {
          data.unlockedTiles.add(`${p.x},${p.y}`);
        }
      }

      const mapKey = `${this.world}/${this.level}`;
      const prevNode = data.nodes.find((n) => n.file === this.previousPuzzle && data.unlocked.has(n.file));
      const savedPos = this.mapCursorPosByLevel.get(mapKey);
      if (prevNode) {
        this.mapCursorPos = [prevNode.x, prevNode.y];
        this.mapCursor = prevNode.file;
      } else if (savedPos && data.unlockedTiles.has(`${savedPos[0]},${savedPos[1]}`)) {
        this.mapCursorPos = [savedPos[0], savedPos[1]];
        this.mapCursor = data.nodeAt.get(`${savedPos[0]},${savedPos[1]}`)?.file || null;
      } else if (this.mapCursorPos && data.unlockedTiles.has(`${this.mapCursorPos[0]},${this.mapCursorPos[1]}`)) {
        this.mapCursor = data.nodeAt.get(`${this.mapCursorPos[0]},${this.mapCursorPos[1]}`)?.file || null;
      } else {
        const init = data.nodes.find((n) => n.x === data.selector[0] && n.y === data.selector[1] && data.unlocked.has(n.file));
        const fallback = init || data.nodes.find((n) => data.unlocked.has(n.file)) || data.nodes[0];
        this.mapCursorPos = fallback ? [fallback.x, fallback.y] : [data.selector[0], data.selector[1]];
        this.mapCursor = fallback?.file || null;
      }
      if (this.mapCursorPos) {
        this.mapCursorPosByLevel.set(mapKey, [this.mapCursorPos[0], this.mapCursorPos[1]]);
      }
    }

    findParentMap(world, level) {
      const rootMap = this.worldMeta(world).start || '';
      const customParent = this.levelMeta(world, level).customparent || '';
      if (customParent && customParent !== level && this.bundle.levels[world]?.[customParent]) {
        if (level !== rootMap) return customParent;
        const unlocked = this.completion(customParent) > 0
          || Number(this.store.saveData[`${world}_visited`]?.[customParent] || 0) > 0
          || this.previousPuzzle === customParent;
        return unlocked ? customParent : null;
      }
      if (level === rootMap) return null;

      const cacheKey = `${world}/${level}`;
      if (Object.prototype.hasOwnProperty.call(this.parentMapCache, cacheKey)) {
        return this.parentMapCache[cacheKey];
      }
      const hasChild = (mapFile, target) => {
        const meta = this.store.files[`Data/Worlds/${world}/${mapFile}.ld`];
        if (Number(meta?.general?.leveltype) !== 1) return false;
        const count = Number(meta.general.levels) || 0;
        for (let i = 0; i < count; i++) {
          if (meta.levels?.[`${i}file`] === target) return true;
        }
        return false;
      };
      let found = null;
      if (rootMap && hasChild(rootMap, level)) {
        found = rootMap;
      } else {
        for (const candidate of Object.keys(this.bundle.levels[world] || {})) {
          if (candidate === level) continue;
          if (hasChild(candidate, level)) {
            found = candidate;
            break;
          }
        }
      }
      this.parentMapCache[cacheKey] = found;
      return found;
    }

    moveMapCursor(dirName) {
      const data = this.mapData;
      if (!data || !this.mapCursorPos) return;
      const vec = { right: [1, 0], up: [0, -1], left: [-1, 0], down: [0, 1] }[dirName];
      if (!vec) return;
      const [cx, cy] = this.mapCursorPos;
      const nx = cx + vec[0];
      const ny = cy + vec[1];
      const key = `${nx},${ny}`;
      if (data.unlockedTiles?.has(key)) {
        this.mapCursorPos = [nx, ny];
        this.mapCursor = data.nodeAt.get(key)?.file || null;
        this.mapCursorPosByLevel.set(`${this.world}/${this.level}`, [nx, ny]);
        return;
      }

      // Fallback only for truly disconnected unlocked islands (e.g. Museum "More Unused Levels")
      // that have no path-graph connection (even through closed gates or uncleared paths) to (cx, cy).
      const connectedGraph = new Set([`${cx},${cy}`]);
      const q = [[cx, cy]];
      let head = 0;
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      while (head < q.length) {
        const [x, y] = q[head++];
        for (const [dx, dy] of dirs) {
          const k = `${x + dx},${y + dy}`;
          if (connectedGraph.has(k)) continue;
          if (!data.pathAt.has(k) && !data.nodeAt.has(k)) continue;
          connectedGraph.add(k);
          q.push([x + dx, y + dy]);
        }
      }

      let best = null;
      let bestScore = -Infinity;
      for (const n of data.nodes) {
        if (!data.unlocked.has(n.file)) continue;
        if (connectedGraph.has(`${n.x},${n.y}`)) continue;
        const dx = n.x - cx;
        const dy = n.y - cy;
        const forward = dx * vec[0] + dy * vec[1];
        if (forward <= 0) continue;
        const sideways = Math.abs(dx * vec[1] - dy * vec[0]);
        const score = forward * 4 - sideways * 8 - Math.abs(dx) - Math.abs(dy);
        if (score > bestScore) {
          best = n;
          bestScore = score;
        }
      }
      if (best) {
        this.mapCursorPos = [best.x, best.y];
        this.mapCursor = best.file;
        this.mapCursorPosByLevel.set(`${this.world}/${this.level}`, [best.x, best.y]);
      }
    }

    showLevelIntro(world, level) {
      const meta = this.levelMeta(world, level);
      if (Number(meta.leveltype) === 1) {
        this.levelIntro = null;
        return;
      }
      const match = /^(\d+)level$/.exec(level);
      const subtitle = match ? `LEVEL ${match[1]}` : '';
      const title = (meta.name || level).toUpperCase();
      this.levelIntro = { subtitle, title, until: performance.now() + 900 };
    }

    enterMapCursor() {
      const data = this.mapData;
      const node = data?.nodes.find((n) => n.file === this.mapCursor);
      if (node && data.unlocked.has(node.file) && this.bundle.levels[this.world]?.[node.file]) {
        const targetFile = node.file;
        this.visualTransition(async () => {
          await this.bootLevel(this.world, targetFile);
          this.showLevelIntro(this.world, targetFile);
        }).catch((err) => this.reportLuaError(err, 'enter level'));
      }
    }

    playMusic(song, local) {
      const clean = String(song || '').replace(/\.ogg$/i, '');
      if (!clean) return;
      const worldTracks = this.worldMusicFiles[this.world] || (this.worldMusicFiles[this.world] = new Set(this.bundle.musicFiles?.[this.world] || []));
      let useLocal = !!local;
      if (useLocal && !worldTracks.has(clean)) useLocal = false;
      if (!useLocal && !this.rootMusicFiles.has(clean)) {
        if (worldTracks.has(clean)) useLocal = true;
        else return;
      }
      this.pendingMusic = { song: clean, local: useLocal };
      if (!this.musicEnabled || !this.canPlayOgg) return;
      if (clean === this.musicName && this.music) return;
      this.stopMusic();
      const path = useLocal
        ? `${DATA_ROOT}Worlds/${this.world}/Music/${clean}.ogg`
        : `${DATA_ROOT}Music/${clean}.ogg`;
      const audio = new Audio(encodeURI(path));
      audio.loop = true;
      audio.volume = 0.35;
      audio.play().catch(() => {});
      this.music = audio;
      this.musicName = clean;
    }

    resumeMusicIfReady() {
      if (!this.musicEnabled || !this.canPlayOgg) return;
      if (this.music && this.music.paused) {
        this.music.play().catch(() => {});
      } else if (!this.music && this.pendingMusic) {
        this.playMusic(this.pendingMusic.song, this.pendingMusic.local);
      }
    }

    stopMusic() {
      if (this.music) {
        this.music.pause();
        this.music = null;
        this.musicName = '';
      }
    }

    saveSettings() {
      writeStorageJson(SETTINGS_KEY, {
        musicEnabled: this.musicEnabled,
        disableRestartPrompt: this.disableRestartPrompt,
      });
    }

    toggleMusic() {
      this.musicEnabled = !this.musicEnabled;
      this.saveSettings();
      if (!this.musicEnabled) this.stopMusic();
      else this.resumeMusicIfReady();
      this.rebuildPauseMenu();
    }

    toggleRestartPrompt() {
      this.disableRestartPrompt = !this.disableRestartPrompt;
      this.saveSettings();
      this.rebuildPauseMenu();
    }

    rebuildPauseMenu() {
      const items = [];
      if (this.pauseSubmenu === 'settings') {
        const worldInfo = PLAYABLE_WORLDS.find((w) => w.id === this.world) || { id: this.world, label: this.world.toUpperCase() };
        items.push({ id: 'world', label: `WORLD: ${worldInfo.label}` });
        items.push({ id: 'music', label: `MUSIC: ${this.musicEnabled ? 'ON' : 'OFF'}` });
        items.push({ id: 'restart_prompt', label: `RESTART PROMPT: ${this.disableRestartPrompt ? 'OFF' : 'ON'}` });
        items.push({ id: 'back', label: 'RETURN' });
      } else {
        items.push({ id: 'resume', label: 'RESUME' });
        if (!this.mapMode) {
          const parent = this.findParentMap(this.world, this.level) || this.worldMeta(this.world).start;
          if (parent && parent !== this.level && this.bundle.levels[this.world]?.[parent]) {
            items.push({ id: 'map', label: 'RETURN TO MAP', target: parent });
          }
          items.push({ id: 'restart', label: 'RESTART' });
        } else {
          const parent = this.findParentMap(this.world, this.level);
          if (parent && this.bundle.levels[this.world]?.[parent]) {
            items.push({ id: 'map', label: 'PARENT MAP', target: parent });
          }
        }
        items.push({ id: 'settings', label: 'SETTINGS' });
        items.push({ id: 'menu', label: 'RETURN TO MENU' });
      }
      this.pauseItems = items;
      this.pauseIndex = clamp(this.pauseIndex, 0, Math.max(0, items.length - 1));
    }

    togglePause() {
      if (this.titleVisible || !this.started || this.transitioning) return;
      this.pauseOpen = !this.pauseOpen;
      if (this.pauseOpen) {
        this.pauseSubmenu = null;
        this.pauseIndex = 0;
        this.rebuildPauseMenu();
      }
    }

    activatePauseItem() {
      const item = this.pauseItems[this.pauseIndex];
      if (!item) return;
      if (item.id === 'resume') {
        this.pauseOpen = false;
        this.pauseSubmenu = null;
      } else if (item.id === 'settings') {
        this.pauseSubmenu = 'settings';
        this.pauseIndex = 0;
        this.rebuildPauseMenu();
      } else if (item.id === 'back') {
        this.pauseSubmenu = null;
        this.pauseIndex = 0;
        this.rebuildPauseMenu();
      } else if (item.id === 'restart') {
        this.pauseOpen = false;
        this.pauseSubmenu = null;
        this.bootLevel(this.world, this.level).catch((err) => this.reportLuaError(err, 'restart'));
      } else if (item.id === 'map' && item.target) {
        this.pauseOpen = false;
        this.pauseSubmenu = null;
        this.previousPuzzle = this.level;
        this.visualTransition(() => this.bootLevel(this.world, item.target))
          .catch((err) => this.reportLuaError(err, 'return to map'));
      } else if (item.id === 'world') {
        const idx = PLAYABLE_WORLDS.findIndex((w) => w.id === this.world);
        const nextWorld = PLAYABLE_WORLDS[(idx + 1) % PLAYABLE_WORLDS.length];
        const meta = this.worldMeta(nextWorld.id);
        const startLevel = meta.firstlevel || meta.start || Object.keys(this.bundle.levels[nextWorld.id] || {})[0];
        if (startLevel && this.bundle.levels[nextWorld.id]?.[startLevel]) {
          this.pauseOpen = false;
          this.pauseSubmenu = null;
          this.previousPuzzle = null;
          this.mapCursor = null;
          this.visualTransition(() => this.bootLevel(nextWorld.id, startLevel))
            .catch((err) => this.reportLuaError(err, 'switch world'));
        }
      } else if (item.id === 'music') {
        this.toggleMusic();
      } else if (item.id === 'restart_prompt') {
        this.toggleRestartPrompt();
      } else if (item.id === 'menu') {
        this.pauseOpen = false;
        this.pauseSubmenu = null;
        this.restartConfirm = false;
        this.titleSubmenu = null;
        this.titleEraseConfirm = false;
        this.titleIndex = 0;
        this.titleVisible = true;
      }
    }

    pauseButtonRects() {
      const cx = this.canvas.width / 2;
      const btnW = 238;
      const btnH = 22;
      const gap = 2;
      const startY = 61;
      return this.pauseItems.map((item, i) => {
        const extraGap = item.id === 'menu' ? 12 : 0;
        const y = startY + i * (btnH + gap) + extraGap;
        return { index: i, item, x: cx - btnW / 2, y, w: btnW, h: btnH };
      });
    }

    restartConfirmRects() {
      const cx = this.canvas.width / 2;
      const btnW = 360;
      const btnH = 26;
      return [
        { index: 0, id: 'no', label: 'NO', x: cx - btnW / 2, y: 204, w: btnW, h: btnH },
        { index: 1, id: 'yes', label: 'YES', x: cx - btnW / 2, y: 238, w: btnW, h: btnH },
      ];
    }

    handleRestartConfirmInput(action) {
      if (action === 'up' || action === 'down') {
        this.restartConfirmIndex = 1 - this.restartConfirmIndex;
      } else if (action === 'pause') {
        this.restartConfirm = false;
      } else if (action === 'confirm' || action === 'idle') {
        const confirmed = this.restartConfirmIndex === 1;
        this.restartConfirm = false;
        if (confirmed) {
          this.bootLevel(this.world, this.level).catch((err) => this.reportLuaError(err, 'restart'));
        }
      }
    }

    handleOverlayPointer(clientX, clientY, isClick) {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return false;
      const x = ((clientX - rect.left) / rect.width) * this.canvas.width;
      const y = ((clientY - rect.top) / rect.height) * this.canvas.height;
      if (this.restartConfirm) {
        for (const b of this.restartConfirmRects()) {
          if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
            this.restartConfirmIndex = b.index;
            if (isClick) this.handleRestartConfirmInput('confirm');
            return true;
          }
        }
        return true;
      }
      if (this.pauseOpen) {
        for (const b of this.pauseButtonRects()) {
          if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
            this.pauseIndex = b.index;
            if (isClick) this.activatePauseItem();
            return true;
          }
        }
        return true;
      }
      return false;
    }

    handlePauseInput(action) {
      if (action === 'up') {
        this.pauseIndex = (this.pauseIndex - 1 + this.pauseItems.length) % this.pauseItems.length;
      } else if (action === 'down') {
        this.pauseIndex = (this.pauseIndex + 1) % this.pauseItems.length;
      } else if (action === 'idle' || action === 'confirm') {
        this.activatePauseItem();
      } else if (action === 'pause') {
        this.pauseOpen = false;
      }
    }

    transitionBlobs() {
      const sw = this.canvas.width * 0.5;
      const sh = this.canvas.height * 0.5;
      const blobs = [];
      const add = (count, mult, steps, big, startIndex) => {
        const increment = 360 / count;
        for (let n = 0; n < count; n++) {
          const i = n + startIndex;
          const x = sw + Math.cos((increment * Math.PI / 180) * i) * sw * mult;
          const y = sh - Math.sin((increment * Math.PI / 180) * i) * sh * mult;
          const dist = Math.hypot(y - sh, x - sw);
          const spd = (dist / steps) * 5 + (big ? 0 : (Math.random() * 16 - 9));
          const dir = -Math.atan2(sh - y, sw - x);
          blobs.push({ x, y, vx: Math.cos(dir) * spd * (big ? 1.01 : 1), vy: -Math.sin(dir) * spd, big });
        }
      };
      add(36, 1.5, 50, false, 0);
      add(12, 1.8, 72, true, 1);
      for (const [lx, ly] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const x = sw + lx * sw * 1.8;
        const y = sh + ly * sh * 1.8;
        const dist = Math.hypot(y - sh, x - sw);
        const spd = (dist / 72) * 5;
        const dir = -Math.atan2(sh - y, sw - x);
        blobs.push({ x, y, vx: Math.cos(dir) * spd * 1.01, vy: -Math.sin(dir) * spd, big: true });
      }
      return blobs;
    }

    transitionImage() {
      if (this.transitionMask) return this.transitionMask;
      const img = this.getImage('web/assets/transition_blob.png');
      if (!img) return null;
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const cx = c.getContext('2d');
      cx.drawImage(img, 0, 0);
      cx.globalCompositeOperation = 'source-in';
      cx.fillStyle = '#000';
      cx.fillRect(0, 0, c.width, c.height);
      this.transitionMask = c;
      return c;
    }

    renderTransition(ctx) {
      if (!this.transition) return;
      const img = this.transitionImage();
      if (!img) return;
      const elapsed = (performance.now() - this.transition.start) / 1000;
      for (const b of this.transition.blobs) {
        const x = b.x + b.vx * elapsed * 12;
        const y = b.y + b.vy * elapsed * 12;
        const size = 44 * (b.big ? 1.15 : 1);
        ctx.drawImage(img, x - size / 2, y - size / 2, size, size);
      }
    }

    async visualTransition(action) {
      if (this.transition) return;
      this.transitioning = true;
      const close = this.transitionBlobs();
      this.transition = { blobs: close, start: performance.now() };
      await new Promise((resolve) => setTimeout(resolve, 650));
      await action();
      this.transitioning = true;
      const elapsed = 0.65;
      const open = close.map((b) => ({
        x: b.x + b.vx * elapsed * 12,
        y: b.y + b.vy * elapsed * 12,
        vx: -b.vx,
        vy: -b.vy,
        big: b.big,
      }));
      this.transition = { blobs: open, start: performance.now() };
      await new Promise((resolve) => setTimeout(resolve, 650));
      this.transition = null;
      this.transitioning = false;
    }

    async handleEvents() {
      if (!this.events.length || this.transitioning) return;
      const ev = this.events.shift();
      if (ev === 'restart_instant') {
        await this.bootLevel(this.world, this.level);
      } else if (ev === 'restart') {
        await this.visualTransition(() => this.bootLevel(this.world, this.level));
      } else if (ev === 'levelconversion') {
        const converted = this.level;
        const parent = this.findParentMap(this.world, converted) || this.worldMeta(this.world).start;
        this.previousPuzzle = converted;
        await this.visualTransition(async () => {
          if (parent && this.bundle.levels[this.world]?.[parent]) {
            await this.bootLevel(this.world, parent);
          }
        });
      } else if (ev === 'end' || ev === 'allisdone') {
        const completed = this.level;
        this.store.store('save', this.world, completed, '3');
        if (this.levelBonusCount > 0) this.store.store('save', `${this.world}_bonus`, completed, '1');
        if (ev === 'allisdone') this.store.store('save', this.world, 'done', '1');
        else this.store.store('save', this.world, 'end', '1');
        const parent = this.findParentMap(this.world, completed) || this.worldMeta(this.world).start;
        this.previousPuzzle = completed;
        this.playMusic('ending', 0);
        const worldLabel = (this.worldMeta(this.world).name || this.world).toUpperCase();
        this.endingOverlay = {
          title: ev === 'allisdone' ? 'ALL IS DONE' : 'THE END',
          subtitle: worldLabel,
          target: parent && this.bundle.levels[this.world]?.[parent] ? parent : null,
        };
      } else if (ev === 'win') {
        this.setStatus('level complete');
        this.store.store('save', this.world, this.level, '3');
        if (this.levelBonusCount > 0) this.store.store('save', `${this.world}_bonus`, this.level, '1');
        const completed = this.level;
        const parent = this.findParentMap(this.world, completed);
        let target = null;
        if (parent) {
          this.previousPuzzle = completed;
          target = parent;
        } else {
          const match = /^(\d+)level$/.exec(this.level);
          if (match) {
            const candidate = `${Number(match[1]) + 1}level`;
            if (this.bundle.levels[this.world]?.[candidate] && Number(this.levelMeta(this.world, candidate).leveltype) !== 1) {
              target = candidate;
            }
          }
        }
        await this.visualTransition(async () => {
          if (target) await this.bootLevel(this.world, target);
          else this.setStatus('level complete');
        });
      }
    }

    input(action) {
      if (this.titleVisible || !this.started || this.transitioning || this.events.length) return;
      this.resumeMusicIfReady();

      if (this.endingOverlay) {
        if (action === 'confirm' || action === 'idle' || action === 'pause') {
          const target = this.endingOverlay.target;
          this.endingOverlay = null;
          if (target) {
            this.visualTransition(() => this.bootLevel(this.world, target))
              .catch((err) => this.reportLuaError(err, 'ending return'));
          }
        }
        return;
      }

      if (this.levelIntro) {
        this.levelIntro = null;
        return;
      }

      if (this.restartConfirm) {
        this.handleRestartConfirmInput(action);
        return;
      }

      if (this.pauseOpen) {
        this.handlePauseInput(action);
        return;
      }
      if (action === 'pause') {
        this.togglePause();
        return;
      }
      if (this.mapMode) {
        const hasPlayableYou = !!this.lua?.doStringSync('return __has_playable_you()');
        if (action === 'confirm') {
          this.enterMapCursor();
          return;
        }
        if (action === 'idle') {
          if (hasPlayableYou) this.callLua('command', 'idle');
          else this.enterMapCursor();
          return;
        }
        if (action === 'undo') {
          if (hasPlayableYou) {
            this.callLua('undo');
            const steps = [
              'doupdate', 'smallclear', 'code',
              'doupdate', 'code', 'doupdate',
              'smallclear', 'code', 'findplayer',
              'effectblock', 'diceblock',
            ];
            for (const step of steps) this.callLua(step);
            return;
          }
          const parent = this.findParentMap(this.world, this.level);
          if (parent && this.bundle.levels[this.world]?.[parent]) {
            this.previousPuzzle = this.level;
            this.visualTransition(() => this.bootLevel(this.world, parent))
              .catch((err) => this.reportLuaError(err, 'parent map'));
          }
          return;
        }
        if (action === 'restart_instant' && hasPlayableYou) {
          this.callLua('command', 'restart_instant');
          return;
        }
        if (action === 'right' || action === 'up' || action === 'left' || action === 'down') {
          if (hasPlayableYou) this.callLua('command', action);
          this.moveMapCursor(action);
        }
        return;
      }

      if (action === 'restart_instant' && !this.disableRestartPrompt) {
        this.restartConfirm = true;
        this.restartConfirmIndex = 0;
        this.heldAction = null;
        return;
      }

      const luaAction = action === 'confirm' ? 'idle' : action;
      try {
        if (luaAction === 'undo') {
          this.callLua('undo');
          const steps = [
            'doupdate', 'smallclear', 'code',
            'doupdate', 'code', 'doupdate',
            'smallclear', 'code', 'findplayer',
            'effectblock', 'diceblock',
          ];
          for (const step of steps) this.callLua(step);
          if (this.visionActive || this.system?.spritedata?.values?.[16] === 1) {
            this.callLua('updatevisiontargets');
          }
        } else {
          this.callLua('command', luaAction);
          if (this.visionActive || this.system?.spritedata?.values?.[16] === 1) {
            this.callLua('updatevisiontargets');
          }
        }
      } catch (err) {
        this.reportLuaError(err, luaAction);
      }
    }

    paletteColor(x, y, dim = false) {
      if (!this.paletteReady || !this.palette) return [255, 255, 255];
      const w = this.paletteWidth;
      const h = this.paletteHeight;
      const cx = clamp(Math.floor(x) || 0, 0, w - 1);
      const cy = clamp(Math.floor(y) || 0, 0, h - 1);
      const i = (cy * w + cx) * 3;
      let r = this.palette[i];
      let g = this.palette[i + 1];
      let b = this.palette[i + 2];
      if (dim) {
        r *= 0.25;
        g *= 0.25;
        b *= 0.25;
      }
      return [r, g, b];
    }

    imagePath(obj, dir, frame) {
      const sprite = obj.className === 'edge' ? 'wall' : obj.sprite;
      const file = `${sprite}_${dir}_${frame}.png`;
      let base = obj.root === false ? `${DATA_ROOT}Worlds/${this.world}/Sprites/` : `${DATA_ROOT}Sprites/`;
      if (obj.root !== false) {
        const worldFiles = this.worldSpriteFiles[this.world] || (this.worldSpriteFiles[this.world] = new Set(this.bundle.spriteFiles?.[this.world] || []));
        if (!this.rootSpriteFiles.has(file) && worldFiles.has(file)) {
          base = `${DATA_ROOT}Worlds/${this.world}/Sprites/`;
        }
      }
      return encodeURI(`${base}${file}`);
    }

    getImage(path) {
      let rec = this.images.get(path);
      if (!rec) {
        rec = { img: new Image(), ready: false, failed: false };
        rec.img.onload = () => { rec.ready = true; };
        rec.img.onerror = () => { rec.failed = true; };
        rec.img.src = path;
        this.images.set(path, rec);
      }
      return rec.ready ? rec.img : null;
    }

    tintCanvas(cacheMap, key, img, col) {
      let rec = cacheMap.get(key);
      if (rec) return rec;
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const c = canvas.getContext('2d');
      c.drawImage(img, 0, 0);
      try {
        const data = c.getImageData(0, 0, img.width, img.height);
        const px = data.data;
        for (let i = 0; i < px.length; i += 4) {
          if (px[i + 3] === 0) continue;
          const lum = px[i] / 255;
          px[i] = col[0] * lum;
          px[i + 1] = col[1] * lum;
          px[i + 2] = col[2] * lum;
        }
        c.putImageData(data, 0, 0);
      } catch (_) {
        return img;
      }
      cacheMap.set(key, canvas);
      return canvas;
    }

    tintedImage(obj, dir, frame) {
      const path = this.imagePath(obj, dir, frame);
      const key = `${path}|${obj.colour[0]},${obj.colour[1]}`;
      const cached = this.tinted.get(key);
      if (cached) return cached;
      const img = this.getImage(path);
      if (!img) return null;
      const col = this.paletteColor(obj.colour[0], obj.colour[1]);
      return this.tintCanvas(this.tinted, key, img, col);
    }

    spriteDir(obj) {
      const tiling = obj.values[2];
      if (tiling === 1) return clamp(Math.floor(obj.direction) || 0, 0, 31);
      if (tiling === 2 || tiling === 3) {
        const vd = Math.floor(obj.values[9] || 0);
        return (((Math.floor(obj.values[5] || 0) * 8 + vd) % 32) + 32) % 32;
      }
      return 0;
    }

    renderWorldParticles(ctx) {
      if (this.particleType !== 'world' || !this.worldParticleSpots.length) return;
      const img = this.getImage(encodeURI(`${DATA_ROOT}Sprites/flower_0_1.png`));
      if (!img) return;
      const col = this.paletteColor(4, 0);
      const sprite = this.tintCanvas(this.specialCache, `world-flower:${col.join(',')}`, img, col);
      ctx.globalAlpha = 0.5;
      for (const [fx, fy, scale] of this.worldParticleSpots) {
        const size = this.tile * scale;
        const cx = this.xoffset + this.width * this.tile * fx;
        const cy = this.yoffset + this.height * this.tile * fy;
        ctx.drawImage(sprite, Math.round(cx - size / 2), Math.round(cy - size / 2), size, size);
      }
      ctx.globalAlpha = 1;
    }

    renderLevelImages(ctx) {
      if (!this.levelImages.length) return;
      const x = this.xoffset + this.tile;
      const y = this.yoffset + this.tile;
      const w = (this.width - 2) * this.tile;
      const h = (this.height - 2) * this.tile;
      const frame = (Math.floor(this.tick / 24) % 3) + 1;
      for (const name of this.levelImages) {
        const img =
          this.getImage(encodeURI(`${DATA_ROOT}Worlds/${this.world}/Images/${name}_${frame}.png`)) ||
          this.getImage(encodeURI(`${DATA_ROOT}Worlds/${this.world}/Images/${name}_1.png`));
        if (img) ctx.drawImage(img, Math.round(x), Math.round(y), Math.round(w), Math.round(h));
      }
    }

    renderLevelSpecials(ctx) {
      for (const sp of this.specials) {
        const parts = sp.data.split(',');
        if (parts[0] !== 'flower') continue;
        const variant = Math.max(1, Number(parts[3]) || 1);
        const frame = ((Math.floor(this.tick / 12) + variant) % 3) + 1;
        const img = this.getImage(encodeURI(`${DATA_ROOT}Sprites/flower_0_${frame}.png`));
        if (!img) continue;
        const col = this.paletteColor(Number(parts[1]) || 0, Number(parts[2]) || 3);
        const sprite = this.tintCanvas(this.specialCache, `special-flower:${frame}:${col.join(',')}`, img, col);
        const cx = this.xoffset + (sp.x + 0.5) * this.tile;
        const cy = this.yoffset + (sp.y + 0.5) * this.tile;
        ctx.drawImage(sprite, Math.round(cx - this.tile / 2), Math.round(cy - this.tile / 2), this.tile, this.tile);
      }
    }

    tintedFont(color = '#ffffff') {
      const sheet = this.getImage('web/assets/baba_font.png');
      if (!sheet) return null;
      const key = String(color || '#ffffff');
      if (this.fontCache.has(key)) return this.fontCache.get(key);
      const c = document.createElement('canvas');
      c.width = sheet.width;
      c.height = sheet.height;
      const cctx = c.getContext('2d');
      cctx.imageSmoothingEnabled = false;
      cctx.drawImage(sheet, 0, 0);
      cctx.globalCompositeOperation = 'source-in';
      cctx.fillStyle = key;
      cctx.fillRect(0, 0, c.width, c.height);
      this.fontCache.set(key, c);
      return c;
    }

    tintedLogo(color = '#ffffff') {
      const img = this.getImage('./web/assets/title_logo.png');
      if (!img) return null;
      const key = `logo:${color}`;
      const cached = this.fontCache.get(key);
      if (cached) return cached;
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.drawImage(img, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = color;
      g.fillRect(0, 0, c.width, c.height);
      this.fontCache.set(key, c);
      return c;
    }

    drawBitmapText(ctx, text, x, y, scale = 1, color = '#ffffff', align = 'left', baseline = 'top', spacing = 1) {
      const str = String(text ?? '').toUpperCase();
      if (!str) return;
      const sheet = this.tintedFont(color);
      if (!sheet) {
        ctx.save();
        ctx.fillStyle = color;
        ctx.font = `bold ${Math.round(16 * scale)}px BabaFont,monospace`;
        ctx.textAlign = align;
        ctx.textBaseline = baseline;
        ctx.fillText(str, x, y);
        ctx.restore();
        return;
      }
      const gw = 8;
      const gh = 24;
      const step = (gw + spacing) * scale;
      const spaceAdv = 7 * scale;
      let totalW = 0;
      for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        totalW += ch === ' ' ? spaceAdv : step;
      }
      if (str.length > 0 && str[str.length - 1] !== ' ') totalW -= spacing * scale;

      let ox = x;
      if (align === 'center') ox = x - totalW / 2;
      else if (align === 'right') ox = x - totalW;

      const drawH = gh * scale;
      let oy = y;
      if (baseline === 'middle') oy = y - drawH / 2;
      else if (baseline === 'bottom') oy = y - drawH;

      const prevSmooth = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = false;
      let cx = ox;
      for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (ch === ' ') {
          cx += spaceAdv;
          continue;
        }
        const idx = BABA_FONT_MAP[ch];
        if (idx !== undefined) {
          ctx.drawImage(sheet, idx * gw, 0, gw, gh, Math.round(cx), Math.round(oy), Math.round(gw * scale), Math.round(drawH));
        } else {
          ctx.save();
          ctx.fillStyle = color;
          ctx.font = `bold ${Math.round(14 * scale)}px BabaFont,monospace`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(ch, Math.round(cx), Math.round(oy + 4 * scale));
          ctx.restore();
        }
        cx += step;
      }
      ctx.imageSmoothingEnabled = prevSmooth;
    }

    renderControlSpecials(ctx) {
      if (!this.controlSpecialGroups.length) return;
      const dirs = { right: 0, up: 8, left: 16, down: 24 };
      const frame = (Math.floor(this.tick / 12) % 3) + 1;

      for (const group of this.controlSpecialGroups) {
        for (const s of group.items) {
          const base = s.control.replace(/2$/, '');
          const cx = this.xoffset + (s.x + 0.5) * this.tile;
          const cy = this.yoffset + (s.y + 0.5) * this.tile;
          const wide = base === 'idle' || base === 'wait';
          const rw = this.tile * (wide ? 0.82 : 0.42);
          const rh = this.tile * 0.42;

          ctx.fillStyle = 'rgba(0,0,0,.45)';
          ctx.strokeStyle = 'rgba(255,255,255,.92)';
          ctx.lineWidth = Math.max(1.5, this.tile / 12);
          ctx.beginPath();
          ctx.roundRect(cx - rw, cy - rh, rw * 2, rh * 2, this.tile / 6);
          ctx.fill();
          ctx.stroke();

          if (dirs[base] !== undefined) {
            const arrow = { sprite: 'arrow', root: true, colour: [0, 3], values: { 2: 1, 5: dirs[base], 9: 0 }, direction: dirs[base], frame: 0, className: 'arrow' };
            const img = this.tintedImage(arrow, dirs[base], 1);
            if (img) ctx.drawImage(img, cx - rh * 0.62, cy - rh * 0.62, rh * 1.24, rh * 1.24);
          } else {
            const keytext = { undo: 'Z', pause: 'P', restart: 'R', confirm: 'ENTER', idle: 'SPACE', wait: 'SPACE' }[base] || '';
            if (keytext) {
              const s = keytext.length > 1 ? 1 : 1;
              this.drawBitmapText(ctx, keytext, cx, cy, s, '#ffffff', 'center', 'middle', keytext.length > 1 ? 0 : 1);
            }
          }
        }

        const cx = this.xoffset + ((group.minx + group.maxx + 1) / 2) * this.tile;
        const y = this.yoffset + (group.maxy + 1) * this.tile + this.tile * 0.25;
        if (group.family === 'menu') {
          this.drawBitmapText(ctx, 'PAUSE', cx, y + this.tile * 0.48, 1, '#ffffff', 'center', 'middle', 1);
        } else {
          const label = { sprite: `button_${group.family}`, root: false, colour: [0, 3], values: { 2: 0, 5: 0, 9: 0 }, direction: 0, frame: 0, className: 'button' };
          const img = this.tintedImage(label, 0, frame);
          if (img) ctx.drawImage(img, cx - this.tile, y, this.tile * 2, this.tile);
        }
      }
    }

    drawMapCursor(ctx, cx, cy) {
      const frame = (Math.floor(this.tick / 12) % 3) + 1;
      const img = this.getImage(encodeURI(`${DATA_ROOT}Sprites/cursor_0_${frame}.png`));
      if (!img) return;
      const col = this.paletteColor(4, 1);
      const sprite = this.tintCanvas(this.specialCache, `cursor:${frame}:${col.join(',')}`, img, col);
      const size = Math.max(22, this.tile * 1.05);
      ctx.drawImage(sprite, Math.round(cx - size / 2), Math.round(cy - size / 2), size, size);
    }

    drawProgressCounters(ctx) {
      const spores = this.totalWorldClears();
      const blossoms = this.totalAreaClears();
      const xRight = this.canvas.width - 14;
      ctx.save();
      this.drawBitmapText(ctx, String(spores), xRight - 24, 18, 1.0, '#ffffff', 'right', 'middle', 1);
      this.drawBitmapText(ctx, String(blossoms), xRight - 24, 44, 1.0, '#ffffff', 'right', 'middle', 1);
      // Spore / dandelion icon
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(xRight - 10, 14, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(xRight - 10, 19);
      ctx.quadraticCurveTo(xRight - 11, 24, xRight - 15, 27);
      ctx.stroke();
      // Blossom / flower icon
      const flower = this.getImage(`${DATA_ROOT}Sprites/flower_0_${(Math.floor(this.tick / 12) % 3) + 1}.png`);
      if (flower) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(flower, xRight - 22, 32, 22, 22);
      } else {
        ctx.beginPath();
        ctx.arc(xRight - 10, 44, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    drawBabaButton(ctx, x, y, w, h, label, selected, accentColor = '#ffffff', style = 'title') {
      const isPause = style === 'pause';
      ctx.fillStyle = isPause
        ? (selected ? '#385c7a' : '#2b475e')
        : (selected ? '#2c376e' : '#202850');
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = isPause
        ? (selected ? '#8bc6f2' : '#5f9dd1')
        : (selected ? '#788ce0' : '#4759b1');
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      this.drawBitmapText(ctx, label, x + w / 2, y + h / 2, 1, accentColor, 'center', 'middle', 1);
      if (selected) {
        const frame = (Math.floor(this.tick / 12) % 3) + 1;
        const baba = this.getImage(`${DATA_ROOT}Sprites/baba_0_${frame}.png`);
        if (baba) {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(baba, Math.round(x - 26), Math.round(y + (h - 20) / 2), 20, 20);
        }
      }
    }

    renderMapOverlay(ctx) {
      const data = this.mapData;
      if (!data) return;

      const isPathVisible = (p) => {
        if (p.gate > 0) return p.style !== 0;
        if (p.style !== 0) return true;
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const seen = new Set([`${p.x},${p.y}`]);
        const q = [[p.x, p.y]];
        let h = 0;
        while (h < q.length) {
          const [cx, cy] = q[h++];
          for (const [dx, dy] of dirs) {
            const key = `${cx + dx},${cy + dy}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const node = data.nodeAt.get(key);
            if (node && this.completion(node.file) >= 3) return true;
            const np = data.pathAt.get(key);
            if (np && this.isGateOpen(np)) q.push([cx + dx, cy + dy]);
          }
        }
        return false;
      };

      for (const p of data.paths) {
        if (!isPathVisible(p)) continue;
        const cx = this.xoffset + (p.x + 0.5) * this.tile;
        const cy = this.yoffset + (p.y + 0.5) * this.tile;
        if (p.gate > 0 && p.requirement > 0 && !this.isGateOpen(p)) {
          const gateObj = { sprite: 'gate', root: true, colour: [2, 2], values: { 2: -1, 5: 0, 9: 0 }, direction: 0, frame: 0, className: 'gate' };
          const gimg = this.tintedImage(gateObj, 0, (Math.floor(this.tick / 12) % 3) + 1) || this.tintedImage(gateObj, 0, 1);
          if (gimg) {
            ctx.drawImage(gimg, Math.round(cx - this.tile / 2), Math.round(cy - this.tile / 2), this.tile, this.tile);
          }
          const badgeR = Math.max(6, this.tile * 0.28);
          ctx.fillStyle = 'rgba(10, 12, 20, 0.85)';
          ctx.beginPath();
          ctx.arc(cx, cy + this.tile * 0.22, badgeR, 0, Math.PI * 2);
          ctx.fill();
          this.drawBitmapText(ctx, String(p.requirement), cx, cy + this.tile * 0.22, Math.max(0.55, this.tile / 36), '#ffffff', 'center', 'middle', 0);
          continue;
        }
        let dir = 0;
        if (data.pathSet.has(`${p.x + 1},${p.y}`) || data.nodeAt.has(`${p.x + 1},${p.y}`)) dir += 1;
        if (data.pathSet.has(`${p.x},${p.y - 1}`) || data.nodeAt.has(`${p.x},${p.y - 1}`)) dir += 2;
        if (data.pathSet.has(`${p.x - 1},${p.y}`) || data.nodeAt.has(`${p.x - 1},${p.y}`)) dir += 4;
        if (data.pathSet.has(`${p.x},${p.y + 1}`) || data.nodeAt.has(`${p.x},${p.y + 1}`)) dir += 8;
        const line = { sprite: 'line', root: true, colour: [0, 3], values: { 2: 1, 5: dir, 9: 0 }, direction: dir, frame: 0, className: 'line' };
        const img = this.tintedImage(line, dir, 1) || this.tintedImage(line, 0, 1);
        if (img) ctx.drawImage(img, Math.round(cx - this.tile / 2), Math.round(cy - this.tile / 2), this.tile, this.tile);
      }

      for (const n of data.nodes) {
        const unlocked = data.unlocked?.has(n.file);
        const done = this.completion(n.file) >= 3;
        if (n.state === 0 && !unlocked) continue;
        const cx = this.xoffset + (n.x + 0.5) * this.tile;
        const cy = this.yoffset + (n.y + 0.5) * this.tile;
        const nc = this.paletteColor(...(done ? n.clearcolour : n.colour));
        const rgb = `rgb(${nc[0] | 0},${nc[1] | 0},${nc[2] | 0})`;
        const targetMeta = this.levelMeta(this.world, n.file);
        const isArea = Number(targetMeta.leveltype) === 1 || n.style === 2;
        const size = this.tile * 0.78;
        const r = Math.max(3, this.tile * 0.16);

        if (isArea) {
          ctx.fillStyle = 'rgba(14, 14, 22, 0.78)';
          ctx.strokeStyle = rgb;
          ctx.lineWidth = Math.max(2, this.tile * 0.11);
          ctx.beginPath();
          ctx.roundRect(cx - size / 2, cy - size / 2, size, size, r);
          ctx.fill();
          ctx.stroke();
          if (unlocked && !done) {
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(cx, cy, Math.max(2.5, this.tile * 0.14), 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          const label = n.number < 10 ? String(n.number).padStart(2, '0') : String(n.number);
          const textColor = done ? rgb : '#ffffff';
          if (done) {
            ctx.fillStyle = 'rgba(20, 26, 42, 0.9)';
            ctx.strokeStyle = rgb;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(cx - size / 2, cy - size / 2, size, size, r);
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.fillStyle = 'rgba(10, 12, 20, 0.78)';
            ctx.beginPath();
            ctx.roundRect(cx - size * 0.48, cy - size * 0.44, size * 0.96, size * 0.88, r);
            ctx.fill();
          }
          this.drawBitmapText(ctx, label, cx, cy, Math.max(0.6, this.tile / 32), textColor, 'center', 'middle', 0);
        }
      }

      const curNode = data.nodes.find((n) => n.file === this.mapCursor);
      if (this.mapCursorPos) {
        const cx = this.xoffset + (this.mapCursorPos[0] + 0.5) * this.tile;
        const cy = this.yoffset + (this.mapCursorPos[1] + 0.5) * this.tile;
        this.drawMapCursor(ctx, cx, cy);
      } else if (curNode) {
        const cx = this.xoffset + (curNode.x + 0.5) * this.tile;
        const cy = this.yoffset + (curNode.y + 0.5) * this.tile;
        this.drawMapCursor(ctx, cx, cy);
      }

      const targetName = curNode ? (this.levelMeta(this.world, curNode.file).name || curNode.name || '') : '';
      const heading = targetName || this.levelMeta(this.world, this.level).name || 'map';
      this.drawBitmapText(ctx, heading, 14, 4, 1.0, '#ffffff', 'left', 'top', 1);

      const required = Number(this.levelMeta(this.world, this.level).unlockcount) || 0;
      if (required > 0) {
        this.drawBitmapText(ctx, `${this.clearedCount(this.level)}/${required}`, this.canvas.width - 72, 4, 1.0, '#ffffff', 'right', 'top', 1);
      }

      this.drawProgressCounters(ctx);
    }

    renderRestartConfirm(ctx) {
      if (!this.restartConfirm) return;
      ctx.fillStyle = 'rgba(10, 12, 18, 0.84)';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      const cx = this.canvas.width / 2;
      this.drawProgressCounters(ctx);
      this.drawBitmapText(ctx, 'ARE YOU SURE YOU WANT TO RESTART?', cx, 152, 1, '#ffffff', 'center', 'middle', 1);
      this.drawBitmapText(ctx, 'YOU CAN DISABLE THIS PROMPT IN THE SETTINGS', cx, 176, 1, '#7bb8e8', 'center', 'middle', 1);
      for (const b of this.restartConfirmRects()) {
        this.drawBabaButton(ctx, b.x, b.y, b.w, b.h, b.label, b.index === this.restartConfirmIndex, '#ffffff', 'title');
      }
    }

    renderLevelIntro(ctx) {
      if (!this.levelIntro) return;
      if (performance.now() >= this.levelIntro.until) {
        this.levelIntro = null;
        return;
      }
      ctx.fillStyle = '#0e1017';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      const cx = this.canvas.width / 2;
      const cy = this.canvas.height / 2;
      if (this.levelIntro.subtitle) {
        this.drawBitmapText(ctx, this.levelIntro.subtitle, cx, cy - 26, 1, '#d9396a', 'center', 'middle', 2);
      }
      this.drawBitmapText(ctx, this.levelIntro.title, cx, cy + 12, 2, '#ffffff', 'center', 'middle', 2);
    }

    renderNoYouHint(ctx) {
      if (this.mapMode || this.pauseOpen || this.restartConfirm || this.titleVisible || !this.lua) return;
      let hasYou = true;
      try {
        hasYou = !!this.lua.doStringSync('return __has_playable_you()');
      } catch (_) {}
      if (hasYou) return;
      this.drawBitmapText(ctx, 'Z UNDO', 16, 12, 1, '#ffffff', 'left', 'top', 1);
      this.drawBitmapText(ctx, 'R RESTART', 16, 36, 1, '#ffffff', 'left', 'top', 1);
    }

    renderPauseMenu(ctx) {
      if (!this.pauseOpen) return;
      ctx.fillStyle = 'rgba(10, 12, 18, 0.84)';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

      const cx = this.canvas.width / 2;
      const meta = this.levelMeta(this.world, this.level);
      const levelNum = /^(\d+)level$/.exec(this.level);
      const rawName = (meta.name || this.level).toUpperCase();
      const heading = (!this.mapMode && levelNum) ? `LEVEL ${levelNum[1]}: ${rawName}` : rawName;

      this.drawBitmapText(ctx, heading, cx, 6, 1, '#ffffff', 'center', 'top', 1);

      this.drawProgressCounters(ctx);

      const btnW = 238;
      const btnH = 22;
      const gap = 2;
      const startY = 61;
      for (let i = 0; i < this.pauseItems.length; i++) {
        const item = this.pauseItems[i];
        const extraGap = item.id === 'menu' ? 12 : 0;
        const y = startY + i * (btnH + gap) + extraGap;
        this.drawBabaButton(ctx, cx - btnW / 2, y, btnW, btnH, item.label, i === this.pauseIndex, '#ffffff', 'pause');
      }

      if (!this.mapMode && this.lua && !this.pauseSubmenu) {
        let rules = [];
        try {
          const raw = this.lua.doStringSync('return __active_rules()');
          if (raw) rules = String(raw).split('\n').filter(Boolean);
        } catch (_) {}
        if (rules.length) {
          const rulesY = startY + this.pauseItems.length * (btnH + gap) + 26;
          this.drawBitmapText(ctx, 'RULES:', cx, rulesY, 1, '#ffffff', 'center', 'top', 1);
          const maxRows = 7;
          const cols = Math.min(3, Math.ceil(rules.length / maxRows));
          const rowsPerCol = Math.ceil(rules.length / cols);
          const colW = cols === 1 ? 0 : (cols === 2 ? 320 : 265);
          for (let i = 0; i < rules.length; i++) {
            const col = Math.floor(i / rowsPerCol);
            const row = i % rowsPerCol;
            const rx = cx + (col - (cols - 1) / 2) * colW;
            this.drawBitmapText(ctx, rules[i], rx, rulesY + 20 + row * 17, 1, '#ffffff', 'center', 'top', 1);
          }
        }
      }
    }

    renderEnding(ctx) {
      if (!this.endingOverlay) return;
      ctx.fillStyle = '#08080c';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      const cx = this.canvas.width / 2;
      const accent = this.paletteColor(4, 1);
      const accentHex = `rgb(${accent[0] | 0},${accent[1] | 0},${accent[2] | 0})`;
      this.drawBitmapText(ctx, this.endingOverlay.title, cx, 168, 2, accentHex, 'center', 'middle', 2);
      this.drawBitmapText(ctx, this.endingOverlay.subtitle, cx, 232, 1, '#e8e8ee', 'center', 'middle', 1);
      this.drawBitmapText(ctx, 'BABA IS YOU BY ARVI TEIKARI (HEMPULI)', cx, 286, 1, '#9ca4b8', 'center', 'middle', 1);
      if (Math.floor(this.tick / 30) % 2 === 0) {
        this.drawBitmapText(ctx, 'PRESS ENTER OR SPACE TO CONTINUE', cx, this.canvas.height - 54, 1, '#cfd6e6', 'center', 'middle', 1);
      }
    }

    selectedTitleWorld() {
      const savedWorld = this.store.saveData._meta?.last_world;
      return this.titleWorld || (savedWorld && this.bundle.levels[savedWorld] ? savedWorld : this.world);
    }

    hasActiveSave() {
      return this.store.hasProgress(this.store.activeSlot);
    }

    worldClearCountForSlot(worldId, slotIdx = this.store.activeSlot) {
      const slot = this.store.slots[slotIdx] || {};
      const saved = slot[worldId] || {};
      let count = 0;
      for (const [file, val] of Object.entries(saved)) {
        if (Number(val) >= 3 && this.bundle.levels[worldId]?.[file]) {
          if (Number(this.levelMeta(worldId, file).leveltype) !== 1) count++;
        }
      }
      return count;
    }

    launchWorld(worldId, forceMap = false) {
      const meta = this.worldMeta(worldId);
      const firstLevel = meta.firstlevel || meta.start || Object.keys(this.bundle.levels[worldId] || {})[0];
      const mapLevel = meta.start || firstLevel;
      const firstCleared = firstLevel && Number(this.store.saveData[worldId]?.[firstLevel] || 0) >= 3;
      const hasWorldSave = this.store.hasProgress(this.store.activeSlot, worldId);
      const target = (forceMap || firstCleared || hasWorldSave) && mapLevel && this.bundle.levels[worldId]?.[mapLevel]
        ? mapLevel
        : firstLevel;
      this.store.store('save', '_meta', 'last_world', worldId);
      this.titleWorld = worldId;
      this.titleSubmenu = null;
      this.titleEraseConfirm = false;
      this.dismissTitle();
      if (target && this.bundle.levels[worldId]?.[target]) {
        this.previousPuzzle = null;
        this.mapCursor = null;
        this.mapCursorPos = null;
        this.bootLevel(worldId, target).catch((err) => this.reportLuaError(err, 'launch world'));
      }
    }

    titleButtons() {
      if (this.titleEraseConfirm) {
        const cx = this.canvas.width / 2;
        return [
          { id: 'erase_no', label: 'NO', x: cx - 180, y: 230, w: 360, h: 30, color: '#ffffff', row: 0, col: 0 },
          { id: 'erase_yes', label: 'YES, ERASE SAVE', x: cx - 180, y: 266, w: 360, h: 30, color: '#ff8a8a', row: 1, col: 0 },
        ];
      }
      if (this.titleSubmenu === 'start') {
        const cx = this.canvas.width / 2;
        const btns = PLAYABLE_WORLDS.map((w, i) => {
          const clears = this.worldClearCountForSlot(w.id);
          const hasData = this.store.hasProgress(this.store.activeSlot, w.id);
          const status = clears > 0 ? `${clears} CLEARED` : (hasData ? 'IN PROGRESS' : 'NO SAVE DATA');
          return {
            id: `pack:${w.id}`,
            label: `${w.label} - ${status}`,
            x: cx - 220,
            y: 120 + i * 44,
            w: 440,
            h: 36,
            color: '#ffffff',
            row: i,
            col: 0,
          };
        });
        btns.push({ id: 'switch_slot', label: `SWITCH SAVE SLOT (SLOT ${this.store.activeSlot + 1})`, x: cx - 220, y: 274, w: 280, h: 32, color: '#ffffff', row: 3, col: 0 });
        btns.push({ id: 'erase_slot', label: 'ERASE SAVE', x: cx + 68, y: 274, w: 152, h: 32, color: '#ff9e9e', row: 3, col: 1 });
        btns.push({ id: 'sub_back', label: 'RETURN', x: cx - 150, y: 334, w: 300, h: 32, color: '#ffffff', row: 4, col: 0 });
        return btns;
      }
      if (this.titleSubmenu === 'settings') {
        const cx = this.canvas.width / 2;
        return [
          { id: 'music', label: `MUSIC: ${this.musicEnabled ? 'ON' : 'OFF'}`, x: cx - 180, y: 170, w: 360, h: 34, color: '#ffffff', row: 0, col: 0 },
          { id: 'restart_prompt', label: `RESTART PROMPT: ${this.disableRestartPrompt ? 'OFF' : 'ON'}`, x: cx - 180, y: 212, w: 360, h: 34, color: '#ffffff', row: 1, col: 0 },
          { id: 'sub_back', label: 'RETURN', x: cx - 150, y: 270, w: 300, h: 34, color: '#ffffff', row: 2, col: 0 },
        ];
      }
      const hasSave = this.hasActiveSave();
      const btns = [];
      if (hasSave) {
        btns.push({ id: 'continue', label: 'CONTINUE PLAYING', x: 296, y: 247, w: 262, h: 34, color: '#ffffff', row: 0, col: 0 });
      }
      const baseRow = hasSave ? 1 : 0;
      const y0 = hasSave ? 295 : 272;
      btns.push(
        { id: 'start', label: 'START THE GAME', x: 140, y: y0, w: 262, h: 34, color: '#ffffff', row: baseRow, col: 0 },
        { id: 'world', label: 'PLAY LEVELS', x: 452, y: y0, w: 262, h: 34, color: '#ffffff', row: baseRow, col: 1 },
        { id: 'slot_menu', label: `SAVE SLOT: SLOT ${this.store.activeSlot + 1}`, x: 140, y: y0 + 36, w: 262, h: 34, color: '#ffffff', row: baseRow + 1, col: 0 },
        { id: 'settings', label: 'SETTINGS', x: 452, y: y0 + 36, w: 262, h: 34, color: '#ffffff', row: baseRow + 1, col: 1 },
        { id: 'credits', label: 'CREDITS', x: 140, y: y0 + 72, w: 262, h: 34, color: '#ffffff', row: baseRow + 2, col: 0 },
        { id: 'music', label: `MUSIC: ${this.musicEnabled ? 'ON' : 'OFF'}`, x: 452, y: y0 + 72, w: 262, h: 34, color: '#ffffff', row: baseRow + 2, col: 1 },
      );
      return btns;
    }

    activateTitleButton(id) {
      const targetWorld = this.selectedTitleWorld();
      if (id === 'continue') {
        this.launchWorld(targetWorld, false);
      } else if (id === 'start' || id === 'slot_menu') {
        this.titleSubmenu = 'start';
        this.titleIndex = 0;
      } else if (id === 'world') {
        this.launchWorld(targetWorld, true);
      } else if (id === 'settings') {
        this.titleSubmenu = 'settings';
        this.titleIndex = 0;
      } else if (id === 'sub_back') {
        this.titleSubmenu = null;
        this.titleEraseConfirm = false;
        this.titleIndex = 0;
      } else if (id === 'switch_slot') {
        this.store.setSlot(this.store.activeSlot + 1);
        this.mapCursorPosByLevel.clear();
        this.previousPuzzle = null;
        this.mapCursor = null;
        this.mapCursorPos = null;
      } else if (id === 'erase_slot') {
        this.titleEraseConfirm = true;
        this.titleIndex = 0;
      } else if (id === 'erase_no') {
        this.titleEraseConfirm = false;
        this.titleIndex = 0;
      } else if (id === 'erase_yes') {
        this.store.eraseSlot(this.store.activeSlot);
        this.mapCursorPosByLevel.clear();
        this.previousPuzzle = null;
        this.mapCursor = null;
        this.mapCursorPos = null;
        this.titleEraseConfirm = false;
        this.titleIndex = 0;
      } else if (id.startsWith('pack:')) {
        const wId = id.slice(5);
        this.launchWorld(wId, false);
      } else if (id === 'music') {
        this.toggleMusic();
      } else if (id === 'restart_prompt') {
        this.toggleRestartPrompt();
      } else if (id === 'credits') {
        this.endingOverlay = { title: 'BABA IS YOU', subtitle: 'CREATED BY ARVI TEIKARI (HEMPULI)' };
      }
    }

    handleTitleKey(action) {
      if (this.endingOverlay) {
        if (action === 'confirm' || action === 'idle' || action === 'pause') {
          this.endingOverlay = null;
        }
        return;
      }
      if (action === 'pause') {
        if (this.titleEraseConfirm) {
          this.titleEraseConfirm = false;
          this.titleIndex = 0;
        } else if (this.titleSubmenu) {
          this.titleSubmenu = null;
          this.titleIndex = 0;
        }
        return;
      }
      const btns = this.titleButtons();
      if (!btns.length) return;
      const idx = clamp(this.titleIndex || 0, 0, btns.length - 1);
      const cur = btns[idx];
      if (action === 'left' || action === 'right') {
        const sameRow = btns.map((b, i) => ({ b, i })).filter(({ b }) => b.row === cur.row);
        if (sameRow.length > 1) {
          const pos = sameRow.findIndex(({ i }) => i === idx);
          const next = sameRow[(pos + (action === 'right' ? 1 : -1) + sameRow.length) % sameRow.length];
          this.titleIndex = next.i;
        }
      } else if (action === 'up' || action === 'down') {
        const rows = [...new Set(btns.map((b) => b.row))].sort((a, b) => a - b);
        const rPos = rows.indexOf(cur.row);
        const nextRow = rows[(rPos + (action === 'down' ? 1 : -1) + rows.length) % rows.length];
        const inRow = btns.map((b, i) => ({ b, i })).filter(({ b }) => b.row === nextRow);
        const match = inRow.find(({ b }) => b.col === cur.col) || inRow[0];
        if (match) this.titleIndex = match.i;
      } else if (action === 'confirm' || action === 'idle') {
        this.activateTitleButton(cur.id);
      }
    }

    handleTitlePointer(clientX, clientY, isClick) {
      if (this.endingOverlay) {
        if (isClick) this.endingOverlay = null;
        return;
      }
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = ((clientX - rect.left) / rect.width) * this.canvas.width;
      const y = ((clientY - rect.top) / rect.height) * this.canvas.height;
      const btns = this.titleButtons();
      for (let i = 0; i < btns.length; i++) {
        const b = btns[i];
        if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
          this.titleIndex = i;
          if (isClick) this.activateTitleButton(b.id);
          return;
        }
      }
    }

    handleTitleClick(clientX, clientY) {
      this.handleTitlePointer(clientX, clientY, true);
    }

    renderTitle(ctx) {
      if (!this.titleVisible) return;
      ctx.fillStyle = '#08080c';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

      // Authentic 3-frame animated title maze background from Assets.dat[988..990]
      const bgFrame = Math.floor(this.tick / 14) % 3;
      const bgImg = this.getImage(`./web/assets/title_bg_${bgFrame}.png`);
      if (bgImg) {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(bgImg, 0, 0, this.canvas.width, this.canvas.height);
        ctx.fillStyle = 'rgba(8, 8, 12, 0.25)';
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        ctx.restore();
      }

      const cx = this.canvas.width / 2;
      const btns = this.titleButtons();
      const activeIdx = clamp(this.titleIndex || 0, 0, Math.max(0, btns.length - 1));

      if (this.titleEraseConfirm) {
        ctx.fillStyle = 'rgba(8, 10, 18, 0.85)';
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        this.drawBitmapText(ctx, `ARE YOU SURE YOU WANT TO ERASE SLOT ${this.store.activeSlot + 1}?`, cx, 175, 1, '#ffffff', 'center', 'middle', 1);
        this.drawBitmapText(ctx, 'ALL PROGRESS IN THIS SLOT WILL BE LOST', cx, 200, 1, '#ff9e9e', 'center', 'middle', 1);
        for (let i = 0; i < btns.length; i++) {
          const b = btns[i];
          this.drawBabaButton(ctx, b.x, b.y, b.w, b.h, b.label, i === activeIdx, b.color);
        }
        return;
      }

      if (this.titleSubmenu === 'start') {
        ctx.fillStyle = 'rgba(8, 10, 18, 0.85)';
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        this.drawBitmapText(ctx, `CURRENT SAVE SLOT: SLOT ${this.store.activeSlot + 1}`, cx, 42, 1, '#6d83db', 'center', 'middle', 1);
        this.drawBitmapText(ctx, 'SELECT THE LEVELPACK YOU WANT TO PLAY:', cx, 78, 1, '#ffffff', 'center', 'middle', 1);
        for (let i = 0; i < btns.length; i++) {
          const b = btns[i];
          this.drawBabaButton(ctx, b.x, b.y, b.w, b.h, b.label, i === activeIdx, b.color);
        }
        return;
      }

      if (this.titleSubmenu === 'settings') {
        ctx.fillStyle = 'rgba(8, 10, 18, 0.85)';
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        this.drawBitmapText(ctx, 'SETTINGS', cx, 110, 2, '#ffffff', 'center', 'middle', 2);
        for (let i = 0; i < btns.length; i++) {
          const b = btns[i];
          this.drawBabaButton(ctx, b.x, b.y, b.w, b.h, b.label, i === activeIdx, b.color);
        }
        return;
      }

      // Authentic 36x120 tall hand-drawn BABA IS YOU title logo letters from Assets.dat
      const pinkLogo = this.tintedLogo('#d9396a');
      const whiteLogo = this.tintedLogo('#ffffff');
      const logoMap = { B: 0, A: 1, I: 2, S: 3, Y: 4, O: 5, U: 6 };
      if (pinkLogo && whiteLogo) {
        const letters = [
          ['B', -180, true], ['A', -144, true], ['B', -108, true], ['A', -72, true],
          ['I', -12, false], ['S', 22, false],
          ['Y', 84, true], ['O', 120, true], ['U', 156, true],
        ];
        const baseFrame = Math.floor(this.tick / 12) % 3;
        ctx.imageSmoothingEnabled = false;
        for (let i = 0; i < letters.length; i++) {
          const [ch, dx, isPink] = letters[i];
          const col = logoMap[ch];
          const row = (baseFrame + i) % 3;
          const sheet = isPink ? pinkLogo : whiteLogo;
          ctx.drawImage(sheet, col * 36, row * 120, 36, 120, Math.round(cx + dx), 48, 36, 120);
        }
      } else {
        this.drawBitmapText(ctx, 'BABA IS YOU', cx, 108, 2, '#d9396a', 'center', 'middle', 2);
      }

      // Wavy hand-drawn underline beneath the BABA IS YOU logo
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      const wavePhase = (Math.floor(this.tick / 12) % 3) * 1.1;
      for (let x = cx - 196; x <= cx + 196; x += 6) {
        const y = 178 + Math.sin((x - cx) * 0.14 + wavePhase) * 2.5;
        if (x === cx - 196) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      const wId = this.selectedTitleWorld();
      const worldInfo = PLAYABLE_WORLDS.find((w) => w.id === wId) || { label: wId.toUpperCase() };
      for (let i = 0; i < btns.length; i++) {
        const b = btns[i];
        this.drawBabaButton(ctx, b.x, b.y, b.w, b.h, b.label, i === activeIdx, b.color);
      }

      // Slot badge only shown when active save slot has progress (matches .exe)
      if (this.hasActiveSave()) {
        ctx.fillStyle = '#202850';
        ctx.fillRect(572, 237, 270, 54);
        ctx.strokeStyle = '#4759b1';
        ctx.lineWidth = 2;
        ctx.strokeRect(573, 238, 268, 52);
        const frame = (Math.floor(this.tick / 12) % 3) + 1;
        const baba = this.getImage(`${DATA_ROOT}Sprites/baba_0_${frame}.png`);
        if (baba) {
          ctx.fillStyle = '#08080c';
          ctx.fillRect(584, 246, 36, 36);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(baba, 591, 253, 22, 22);
        }
        this.drawBitmapText(ctx, worldInfo.label, 732, 253, 1, '#ffffff', 'center', 'middle', 1);
        this.drawBitmapText(ctx, `SLOT ${this.store.activeSlot + 1}`, 732, 274, 1, '#6d83db', 'center', 'middle', 1);
      }

      this.drawBitmapText(ctx, 'VERSION 481D', 10, this.canvas.height - 4, 1, '#ffffff', 'left', 'bottom', 1);
    }

    drawTrapezoidSprite(ctx, img, x, y, w, h, shaderStr) {
      if (!shaderStr) {
        ctx.drawImage(img, Math.round(x - w / 2), Math.round(y - h / 2), Math.round(w), Math.round(h));
        return;
      }
      const p = shaderStr.split(',').map(Number);
      if (p.length < 6 || p.some(Number.isNaN)) {
        ctx.drawImage(img, Math.round(x - w / 2), Math.round(y - h / 2), Math.round(w), Math.round(h));
        return;
      }
      const [topw, botw, lefth, righth, topc, botc] = p;
      const left = x - w / 2;
      const top = y - h / 2;

      if (Math.abs(topw - botw) > 0.005 || Math.abs(topc - botc) > 0.005) {
        const slices = clamp(Math.ceil(Math.abs(h) / 2), 6, 32);
        const sh = img.height / slices;
        const dh = h / slices;
        for (let i = 0; i < slices; i++) {
          const t = (i + 0.5) / slices;
          const sw = (topw + (botw - topw) * t) * w;
          const sc = (topc + (botc - topc) * t) * w;
          const dx = left + sc - sw / 2;
          const dy = top + i * dh;
          ctx.drawImage(img, 0, i * sh, img.width, sh + 0.5, dx, dy, sw, dh + 0.8);
        }
      } else if (Math.abs(lefth - righth) > 0.005) {
        const slices = clamp(Math.ceil(Math.abs(w) / 2), 6, 32);
        const sw = img.width / slices;
        const dw = w / slices;
        for (let i = 0; i < slices; i++) {
          const t = (i + 0.5) / slices;
          const sh = (lefth + (righth - lefth) * t) * h;
          const dx = left + i * dw;
          const dy = y - sh / 2;
          ctx.drawImage(img, i * sw, 0, sw + 0.5, img.height, dx, dy, dw + 0.8, sh);
        }
      } else {
        ctx.drawImage(img, Math.round(left), Math.round(top), Math.round(w), Math.round(h));
      }
    }

    renderVision3D(ctx) {
      const sd = this.system?.spritedata;
      if (!sd || sd.values[16] !== 1) return false;

      // Smoothly interpolate camera position and angle toward MF_updatevision targets
      const curX = Number(sd.values[18]) || 0;
      const curY = Number(sd.values[19]) || 0;
      const curD = Number(sd.values[20]) || 0;
      const dx = this.visionTargetX - curX;
      const dy = this.visionTargetY - curY;
      const nx = Math.abs(dx) < 0.01 ? this.visionTargetX : curX + dx * 0.35;
      const ny = Math.abs(dy) < 0.01 ? this.visionTargetY : curY + dy * 0.35;
      let dd = ((this.visionTargetDir - curD) % 4 + 6) % 4 - 2;
      const nd = Math.abs(dd) < 0.01 ? this.visionTargetDir : ((curD + dd * 0.32) % 4 + 4) % 4;
      this.callLua('__set_vision_cam', nx, ny, nd);

      this.callLua('extrarender');

      const bg = this.paletteColor(this.backcolour[0], this.backcolour[1], this.backcolourDim);
      ctx.fillStyle = `rgb(${bg[0] | 0},${bg[1] | 0},${bg[2] | 0})`;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

      // Subtle 3D perspective floor grid matching grid_3d()
      const horizonY = this.canvas.height * 0.5;
      const gridCol = this.paletteColor(1, 2);
      ctx.save();
      ctx.strokeStyle = `rgba(${gridCol[0] | 0},${gridCol[1] | 0},${gridCol[2] | 0},0.42)`;
      ctx.lineWidth = 1;
      for (let z = 1; z <= 8; z++) {
        const negz = 8 - z;
        const scale = 13 - (10 - (negz * (0.5 * (negz + 1))) / 2 - 1);
        const gy = horizonY + 12 * scale;
        if (gy <= this.canvas.height) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(this.canvas.width, gy);
          ctx.stroke();
        }
      }
      for (let i = -3; i <= 3; i++) {
        const hor = i - 0.5;
        const xFar = this.canvas.width * 0.5 - hor * 4 * 24;
        const xNear = this.canvas.width * 0.5 - hor * 12 * 24;
        ctx.beginPath();
        ctx.moveTo(xFar, horizonY + 48);
        ctx.lineTo(xNear, this.canvas.height);
        ctx.stroke();
      }
      ctx.restore();

      const camTargetId = sd.values[17];
      const objs = [];
      for (const o of this.objects.values()) {
        if (o.system || o.dead || o.visible === false) continue;
        if (!o.flags?.[20] || (o.values[24] ?? -1) < 0) continue;
        if (o.values[20] === camTargetId && o.values[0] !== 4) continue;
        objs.push(o);
      }

      // Painter's algorithm: far ZPOS first, then lower ZLAYER first, then front wall faces last
      objs.sort((a, b) =>
        (b.values[24] - a.values[24]) ||
        (a.values[14] - b.values[14]) ||
        ((a.values[0] === 4 ? 1 : 0) - (b.values[0] === 4 ? 1 : 0)) ||
        (a.fixed - b.fixed)
      );

      ctx.imageSmoothingEnabled = false;
      for (const o of objs) {
        const frame = ((Math.floor(this.tick / 12) + (o.frame || 0)) % 3) + 1;
        const dir = this.spriteDir(o);
        let img = this.tintedImage(o, dir, frame);
        if (!img) img = this.tintedImage(o, 0, frame) || this.tintedImage(o, dir, 1) || this.tintedImage(o, 0, 1);
        if (!img) continue;

        const w = 24 * (o.scaleX || 1);
        const h = 24 * (o.scaleY || 1);
        if (w <= 0.5 || h <= 0.5) continue;

        let alpha = (o.values[17] === true || o.flags?.[17] === true) ? 0.35 : 1;
        const cc = String(o.strings[8] || '').split(',');
        if (cc.length >= 3) {
          const fog = Number(cc[2]) || 0;
          if (fog > 0) alpha *= clamp(1 - fog / 75, 0.22, 1);
        }
        ctx.globalAlpha = alpha;
        this.drawTrapezoidSprite(ctx, img, o.x, o.y, w, h, o.strings[5]);
        ctx.globalAlpha = 1;
      }

      return true;
    }

    render() {
      const ctx = this.ctx;
      const edgebg = this.paletteColor(1, 0);
      ctx.fillStyle = `rgb(${edgebg[0] | 0},${edgebg[1] | 0},${edgebg[2] | 0})`;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

      ctx.save();
      if (this.levelRotation !== 0) {
        ctx.translate(this.canvas.width / 2, this.canvas.height / 2);
        ctx.rotate((this.levelRotation * Math.PI) / 180);
        ctx.translate(-this.canvas.width / 2, -this.canvas.height / 2);
      }

      const bg = this.paletteColor(this.backcolour[0], this.backcolour[1], this.backcolourDim);
      ctx.fillStyle = `rgb(${bg[0] | 0},${bg[1] | 0},${bg[2] | 0})`;
      ctx.fillRect(
        this.xoffset + this.tile,
        this.yoffset + this.tile,
        (this.width - 2) * this.tile,
        (this.height - 2) * this.tile
      );

      this.renderWorldParticles(ctx);
      this.renderLevelImages(ctx);
      this.renderLevelSpecials(ctx);

      if (this.started && this.visionActive && this.renderVision3D(ctx)) {
        // Rendered via first-person 3D vision pipeline
      } else if (this.started) {
        const objs = [...this.objects.values()].filter(
          (o) => !o.system && !o.dead && o.visible !== false && o.className !== 'edge'
        );
        objs.sort((a, b) => (a.values[14] - b.values[14]) || (a.fixed - b.fixed));
        ctx.imageSmoothingEnabled = false;

        for (const o of objs) {
          if (!o.pixel && o.positioned && o.values[21] === 0) {
            const tx = this.xoffset + (o.values[3] + 0.5) * this.tile;
            const ty = this.yoffset + (o.values[4] + 0.5) * this.tile;
            if (Math.abs(tx - o.x) + Math.abs(ty - o.y) < 0.4) {
              o.x = tx;
              o.y = ty;
            } else {
              o.x += (tx - o.x) * 0.35;
              o.y += (ty - o.y) * 0.35;
            }
          }
          const x = o.pixel || o.positioned ? o.x : this.xoffset + (o.values[3] + 0.5) * this.tile;
          const y = o.pixel || o.positioned ? o.y : this.yoffset + (o.values[4] + 0.5) * this.tile;
          const frame = ((Math.floor(this.tick / 12) + (o.frame || 0)) % 3) + 1;
          const dir = this.spriteDir(o);
          let img = this.tintedImage(o, dir, frame);
          if (!img) img = this.tintedImage(o, 0, frame) || this.tintedImage(o, dir, 1) || this.tintedImage(o, 0, 1);
          if (!img) continue;

          const w = this.tile * (o.scaleX || 1);
          const h = this.tile * (o.scaleY || 1);
          if (o.values[17] === true || o.flags?.[17] === true) ctx.globalAlpha = 0.35;
          ctx.drawImage(img, Math.round(x - w / 2), Math.round(y - h / 2), w, h);
          ctx.globalAlpha = 1;
        }

        if (!(this.mapMode && this.totalWorldClears() > 0)) {
          this.renderControlSpecials(ctx);
        }
        if (this.mapMode) this.renderMapOverlay(ctx);
      }

      ctx.restore();
      this.renderNoYouHint(ctx);
      this.renderLevelIntro(ctx);
      this.renderRestartConfirm(ctx);
      this.renderPauseMenu(ctx);
      this.renderTransition(ctx);
      this.renderTitle(ctx);
      this.renderEnding(ctx);
    }

    async loadPaletteImage(path) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`Failed to load palette ${path}`));
        img.src = encodeURI(path);
      });
    }

    async loadPalette(name = 'default.png', root = true, world = this.world) {
      const requestedPath = (root ? `${DATA_ROOT}Palettes/` : `${DATA_ROOT}Worlds/${world}/Palettes/`) + name;
      const fallbackPath = `${DATA_ROOT}Palettes/default.png`;
      const previousPath = this.palettePath;

      const applyEntry = (path, entry, palName, palRoot) => {
        this.palette = entry.data;
        this.paletteWidth = entry.width;
        this.paletteHeight = entry.height;
        this.paletteName = palName;
        this.paletteRoot = palRoot;
        this.palettePath = path;
        if (previousPath !== path) {
          this.tinted.clear();
          this.specialCache.clear();
        }
        this.paletteReady = true;
      };

      const loadPath = async (path, palName, palRoot) => {
        if (this.paletteCache.has(path)) {
          applyEntry(path, this.paletteCache.get(path), palName, palRoot);
          return;
        }
        const img = await this.loadPaletteImage(path);
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, img.width, img.height).data;
        const data = new Uint8Array(img.width * img.height * 3);
        for (let i = 0, j = 0; i < d.length; i += 4, j += 3) {
          data[j] = d[i];
          data[j + 1] = d[i + 1];
          data[j + 2] = d[i + 2];
        }
        const entry = { data, width: img.width, height: img.height };
        this.paletteCache.set(path, entry);
        applyEntry(path, entry, palName, palRoot);
      };

      try {
        await loadPath(requestedPath, name, root);
      } catch (_) {
        if (requestedPath !== fallbackPath) {
          await loadPath(fallbackPath, 'default.png', true);
        } else {
          throw new Error('Failed to load default palette');
        }
      }
    }

    resizeCanvas() {
      const scale = Math.min(window.innerWidth / this.canvas.width, window.innerHeight / this.canvas.height);
      this.canvas.style.width = `${Math.floor(this.canvas.width * scale)}px`;
      this.canvas.style.height = `${Math.floor(this.canvas.height * scale)}px`;
    }

    dismissTitle() {
      if (!this.titleVisible) return;
      this.titleVisible = false;
      this.titleWorld = null;
      this.canvas.focus();
      this.resumeMusicIfReady();
    }

    async start() {
      this.setStatus('loading data…');
      window.addEventListener('resize', () => this.resizeCanvas());
      await this.loadPalette();

      // Always start cleanly at baba/0level on fresh boot (never silently restore stale mid-puzzle state).
      this.world = 'baba';
      this.level = '0level';
      await this.bootLevel(this.world, this.level);

      let lastFrameTime = performance.now();
      const loop = (now) => {
        const dtMs = Math.min(100, Math.max(0, (now || performance.now()) - lastFrameTime));
        lastFrameTime = now || performance.now();
        this.tick++;

        // Smooth built-in hold-to-repeat matching Baba Is You.exe (~170ms delay, ~115ms repeat)
        if (this.heldAction && this.started && !this.titleVisible && !this.pauseOpen && !this.restartConfirm && !this.transitioning && !this.events.length && !this.levelIntro) {
          this.holdTimerMs += dtMs;
          const threshold = this.holdRepeating ? 115 : 170;
          if (this.holdTimerMs >= threshold) {
            this.holdTimerMs -= threshold;
            this.holdRepeating = true;
            this.input(this.heldAction);
          }
        } else {
          this.holdTimerMs = 0;
          this.holdRepeating = false;
        }

        if (this.started && !this.titleVisible && !this.pauseOpen && !this.restartConfirm && !this.transitioning && !this.mapMode && !this.events.length && !this.levelIntro) {
          const autoOn = this.system?.generaldata5?.values?.[15] || 0;
          if (autoOn > 0) {
            const delay = Math.max(1, Number(this.system?.generaldata5?.values?.[17]) || 10);
            this.autoTimer += dtMs / (1000 / 60);
            if (this.autoTimer >= delay) {
              this.autoTimer -= delay;
              if (this.autoTimer >= delay) this.autoTimer = 0;
              this.callLua('command_auto');
            }
          } else {
            this.autoTimer = 0;
          }
        }
        this.handleEvents().catch((err) => this.reportLuaError(err, 'event'));
        this.render();
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
  }

  function populateLevelSelect(rt) {
    const select = document.getElementById('level-select');
    if (!select) return;
    const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true });
    for (const world of Object.keys(rt.bundle.levels).sort()) {
      const group = document.createElement('optgroup');
      group.label = world;
      for (const level of Object.keys(rt.bundle.levels[world]).sort(natural)) {
        const option = document.createElement('option');
        option.value = `${world}/${level}`;
        const meta = rt.store.files[`Data/Worlds/${world}/${level}.ld`]?.general || {};
        option.textContent = level + (meta.name ? ` — ${meta.name}` : '');
        if (world === rt.world && level === rt.level) option.selected = true;
        group.appendChild(option);
      }
      select.appendChild(group);
    }
    select.addEventListener('change', () => {
      const [world, level] = select.value.split('/');
      rt.bootLevel(world, level).catch((err) => rt.reportLuaError(err, 'level select'));
      rt.canvas.focus();
    });
  }

  async function main() {
    const status = document.getElementById('status');
    const canvas = document.getElementById('game');
    try {
      const resp = await fetch('web/game-data.json');
      if (!resp.ok) throw new Error(`Failed to load web/game-data.json (${resp.status})`);
      const bundle = await resp.json();
      const rt = new BabaRuntime(canvas, status, bundle);
      window.babaRuntime = rt;
      populateLevelSelect(rt);

      const keymap = {
        ArrowRight: 'right',
        ArrowUp: 'up',
        ArrowLeft: 'left',
        ArrowDown: 'down',
        d: 'right',
        D: 'right',
        w: 'up',
        W: 'up',
        a: 'left',
        A: 'left',
        s: 'down',
        S: 'down',
        z: 'undo',
        Z: 'undo',
        Backspace: 'undo',
        r: 'restart_instant',
        R: 'restart_instant',
        ' ': 'idle',
        Enter: 'confirm',
        Escape: 'pause',
        p: 'pause',
        P: 'pause',
      };

      const repeatableActions = new Set(['right', 'up', 'left', 'down', 'undo']);

      canvas.addEventListener('pointermove', (e) => {
        if (rt.titleVisible) {
          rt.handleTitlePointer(e.clientX, e.clientY, false);
        } else if (rt.pauseOpen || rt.restartConfirm) {
          rt.handleOverlayPointer(e.clientX, e.clientY, false);
        }
      });

      canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        if (rt.titleVisible) {
          rt.handleTitlePointer(e.clientX, e.clientY, true);
        } else if (rt.levelIntro) {
          rt.levelIntro = null;
        } else if (rt.pauseOpen || rt.restartConfirm) {
          rt.handleOverlayPointer(e.clientX, e.clientY, true);
        } else {
          rt.canvas.focus();
          rt.resumeMusicIfReady();
        }
      });

      window.addEventListener('blur', () => {
        rt.keysDown.clear();
        rt.heldAction = null;
        rt.holdTimerMs = 0;
        rt.holdRepeating = false;
      });

      window.addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.target && e.target.tagName === 'SELECT') return;
        if (rt.titleVisible) {
          if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab'].includes(e.key)) return;
          e.preventDefault();
          const titleAction = keymap[e.key];
          if (rt.endingOverlay) {
            rt.endingOverlay = null;
          } else if (titleAction && ['up', 'down', 'left', 'right', 'confirm', 'idle', 'pause'].includes(titleAction)) {
            rt.handleTitleKey(titleAction);
          }
          return;
        }
        const action = keymap[e.key];
        if (action) {
          e.preventDefault();
          if (repeatableActions.has(action)) {
            if (e.repeat) return;
            rt.keysDown.add(action);
            rt.heldAction = action;
            rt.holdTimerMs = 0;
            rt.holdRepeating = false;
            rt.input(action);
          } else {
            if (e.repeat) return;
            rt.keysDown.add(action);
            rt.input(action);
          }
        }
      });

      window.addEventListener('keyup', (e) => {
        const action = keymap[e.key];
        if (action) {
          rt.keysDown.delete(action);
          if (rt.heldAction === action) {
            const fallback = [...rt.keysDown].find((a) => repeatableActions.has(a)) || null;
            rt.heldAction = fallback;
            rt.holdTimerMs = 0;
            rt.holdRepeating = false;
          }
        }
      });

      await rt.start();
    } catch (err) {
      console.error(err);
      if (status) {
        status.style.display = 'block';
        status.textContent = `Failed to load: ${err?.message || err}`;
      }
    }
  }

  main();
})();
