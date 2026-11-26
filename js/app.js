/**
 * PRISM SHIFT by OJDub — Main Game Controller, Critter Sanctuary, Gestures & Blitz Fever
 */

import {
  COLOR,
  COLOR_INFO,
  TILE_TYPE,
  cloneBoard,
  simulateBoard,
  rotateTile,
  slideTile,
  findRailAt,
  canRotateTile,
  solveBoardBFS,
  stepReactiveCritters
} from './engine.js';
import {
  CAMPAIGN_LEVELS,
  getCampaignLevel,
  generateDailyBoard,
  generateBlitzBoard,
  generateZenBoard,
  getUTCDateKey
} from './levels.js';
import { AudioEngine } from './audio.js';
import { PrismRenderer, getCritterName } from './renderer.js';
import { LeaderboardClient, AVATAR_BADGES } from './leaderboard.js';
import { MECHANICS, SEEN_KEY, detectMechanics } from './mechanics.js';
import { renderShareCard } from './sharecard.js';

const CAMPAIGN_SAVE_KEY = 'prism_campaign_stars_v1';
const DAILY_SAVE_KEY = 'prism_daily_streak_v1';
const SANCTUARY_SAVE_KEY = 'prism_sanctuary_v1';
const TUTORIAL_KEY = 'prism_tutorial_done_v1';

const SANCTUARY_ROSTER = [
  { id: 'axolotl',   name: 'Meredith',  role: 'Cyan Beam',     emoji: '🦎', colorMask: COLOR.CYAN,    starter: true },
  { id: 'fox',       name: 'Tabitha',   role: 'Magenta Beam',  emoji: '🦊', colorMask: COLOR.MAGENTA, starter: true },
  { id: 'corgi',     name: 'Alexandra', role: 'Yellow Beam',   emoji: '🐶', colorMask: COLOR.YELLOW,  starter: true },
  { id: 'cat',       name: 'Linda',     role: 'Violet Mix',    emoji: '🐱', colorMask: COLOR.VIOLET },
  { id: 'frog',      name: 'Logan',     role: 'Emerald Mix',   emoji: '🐸', colorMask: COLOR.EMERALD },
  { id: 'alligator', name: 'Melissa',   role: 'Amber Mix',     emoji: '🐊', colorMask: COLOR.AMBER },
  { id: 'bunny',     name: 'Levi',      role: 'Pure White',    emoji: '🐰', colorMask: COLOR.WHITE },
  { id: 'dragon',    name: 'Brendan',   role: 'Color Muncher', emoji: '🐲', tileType: TILE_TYPE.MUNCHER },
  { id: 'turtle',    name: 'Kenneth',   role: 'Shy Mirror',    emoji: '🐢', tileType: TILE_TYPE.TURTLE }
];

const TUTORIAL_STEPS = [
  {
    tone: 'cyan',
    glyph: '◤',
    title: 'Tap to rotate',
    body: 'Tap any prism to turn it 90°. Its diagonal face bends the beam in a new direction.'
  },
  {
    tone: 'violet',
    glyph: '✳',
    title: 'Mix the colours',
    body: 'Cross two beams on the same face to forge Violet, Emerald or Amber. All three together make White.'
  },
  {
    tone: 'emerald',
    glyph: '◉',
    title: 'Hold for X-Ray',
    body: 'Hold the board to see every beam and where they mix. Swipe a prism on a rail groove to slide it.'
  }
];

class PrismShiftApp {
  constructor() {
    this.canvas = document.getElementById('gameCanvas');
    this.playfieldWrap = document.getElementById('playfieldWrap');
    this.appShell = document.getElementById('appShell');

    this.audio = new AudioEngine();
    this.renderer = new PrismRenderer(this.canvas);
    this.lb = new LeaderboardClient();

    // Hot-path DOM references (the render loop must not query the document every frame)
    this.els = {};
    for (const id of [
      'hudModeLabel', 'statusPill', 'statusPrimary', 'hintCaption', 'btnUndo',
      'blitzBarFill', 'blitzBarWrap', 'ghostRivalBar', 'toast'
    ]) {
      this.els[id] = document.getElementById(id);
    }
    this._hudKey = null;
    this._lastFocus = null;

    this.mode = 'campaign';
    this.campaignLevelNum = 1;
    this.board = null;
    this.initialBoard = null;
    this.sim = null;
    this.undoStack = [];
    this.moves = 0;
    this.inputLocked = false;

    this.lockTimer = 0;
    this.prevSatisfiedCount = 0;
    this.cascading = false;

    // Blitz & Ghost Rival state
    this.blitzTime = 60.0;
    this.blitzScore = 0;
    this.blitzBoardsCleared = 0;
    this.blitzComboIdx = 0;
    this.blitzMaxCombo = 1;
    this.blitzRunSeed = '';
    this.blitzStartWallMs = 0;
    this.blitzLastTickSec = 10;
    this.blitzActive = false;
    this.ghostRival = { handle: 'MeredithBot', score: 1200 };

    // Zen state
    this.zenSeed = Date.now().toString(36);
    this.zenIndex = 0;
    this.zenCleared = 0;

    this.pointer = null;
    this.xrayTimer = null;

    this.campaignStars = this._loadJson(CAMPAIGN_SAVE_KEY, {});
    this.dailyState = this._loadJson(DAILY_SAVE_KEY, { streak: 0, lastDate: '', bestMoves: null });
    this.sanctuary = this._initSanctuary();
    this.lbTab = 'blitz-all';

    // Mechanic tutorials: one intro card per mechanic, remembered across sessions
    this.mechanicsSeen = this._loadJson(SEEN_KEY, {});
    this.pendingMechanics = [];
    this.introOpen = false;

    this.tutorialSeen = Boolean(this._loadJson(TUTORIAL_KEY, { done: false }).done);
    this.tutorialStep = 0;
    this.deferredInstall = null;

    this._bindUI();
    this._initOverlayA11y();
    this._bindCanvasGestures();
    this._setupResize();
    this._registerServiceWorker();
    this._setupInstallPrompt();

    this.loadCampaignLevel(this._getHighestUnlockedLevel(), false);
    this._updateMuteIcon();
    this._refreshDailyDesc();
    this._updateSplashStats();
    this.lb.syncOfflineQueue();
    this._handleDeepLink();

    this.lastFrame = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
    } catch {
      return fallback;
    }
  }

  _initSanctuary() {
    const saved = this._loadJson(SANCTUARY_SAVE_KEY, {});
    if (saved.duck) {
      saved.corgi = saved.corgi || saved.duck;
      delete saved.duck;
    }
    if (saved.bear) {
      saved.alligator = saved.alligator || saved.bear;
      delete saved.bear;
    }
    for (const c of SANCTUARY_ROSTER) {
      if (!saved[c.id]) {
        saved[c.id] = { unlocked: Boolean(c.starter), pets: 0 };
      } else if (c.starter) {
        saved[c.id].unlocked = true;
      }
    }
    localStorage.setItem(SANCTUARY_SAVE_KEY, JSON.stringify(saved));
    return saved;
  }

  _saveSanctuary() {
    localStorage.setItem(SANCTUARY_SAVE_KEY, JSON.stringify(this.sanctuary));
  }

  _rescueCrittersFromBoard() {
    const newlyUnlocked = [];
    for (const rs of this.sim.receptorStates) {
      if (!rs.satisfied) continue;
      const entry = SANCTUARY_ROSTER.find((c) => c.colorMask === rs.targetColor);
      if (entry && !this.sanctuary[entry.id]?.unlocked) {
        this.sanctuary[entry.id] = { unlocked: true, pets: 0 };
        newlyUnlocked.push(entry.name);
      }
    }
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        const t = this.board.grid[r][c];
        if (!t) continue;
        const entry = SANCTUARY_ROSTER.find((x) => x.tileType === t.type);
        if (entry && !this.sanctuary[entry.id]?.unlocked) {
          this.sanctuary[entry.id] = { unlocked: true, pets: 0 };
          newlyUnlocked.push(entry.name);
        }
      }
    }
    if (newlyUnlocked.length > 0) {
      this._saveSanctuary();
      this.showToast(`Rescued ${newlyUnlocked.join(' & ')} to Sanctuary!`);
    }
  }

  _getHighestUnlockedLevel() {
    let maxDone = 0;
    for (const k of Object.keys(this.campaignStars)) {
      maxDone = Math.max(maxDone, Number(k) || 0);
    }
    return Math.min(CAMPAIGN_LEVELS.length, maxDone + 1);
  }

  _updateSplashStats() {
    const stars = Object.values(this.campaignStars)
      .reduce((sum, n) => sum + (Number(n) || 0), 0);
    const critters = Object.values(this.sanctuary)
      .filter((c) => c && c.unlocked).length;

    const set = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(value);
    };
    set('spStars', stars);
    set('spStarsTotal', `/${CAMPAIGN_LEVELS.length * 3}`);
    set('spCritters', critters);
    set('spCritterTotal', `/${SANCTUARY_ROSTER.length}`);
    set('spStreak', this.dailyState.streak);
  }

  /**
   * Shared links open straight into a board: ?level=13, ?daily=2026-11-26, ?seed=abc123
   */
  _handleDeepLink() {
    const params = new URLSearchParams(window.location.search);
    const level = Number(params.get('level'));
    const daily = params.get('daily');
    const seed = params.get('seed');

    if (Number.isInteger(level) && level >= 1) {
      this._closeAllOverlays();
      this.loadCampaignLevel(level, false);
      return true;
    }
    if (daily && /^\d{4}-\d{2}-\d{2}$/.test(daily)) {
      this._closeAllOverlays();
      this.mode = 'daily';
      this._setBoard(generateDailyBoard(daily));
      this._updateSecondaryButton();
      return true;
    }
    if (seed) {
      this._closeAllOverlays();
      this.zenSeed = String(seed).slice(0, 40);
      this.startMode('zen');
      return true;
    }
    return false;
  }

  /** Canonical link that reopens the board the player is looking at. */
  _shareUrl() {
    const url = new URL(window.location.href);
    url.hash = '';
    url.search = '';
    if (this.mode === 'campaign') {
      url.searchParams.set('level', String(this.campaignLevelNum));
    } else if (this.mode === 'daily' && this.board?.dateKey) {
      url.searchParams.set('daily', this.board.dateKey);
    } else if (this.mode === 'zen') {
      url.searchParams.set('seed', this.zenSeed);
    }
    return url.toString();
  }

  _registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }

  _setupResize() {
    const doResize = () => {
      const rect = this.playfieldWrap.getBoundingClientRect();
      // Leave room for the hint caption that sits under the board
      const captionH = this.els.hintCaption ? this.els.hintCaption.offsetHeight : 0;
      this.renderer.resize(rect.width - 32, rect.height - captionH - 24);
    };
    doResize();
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(doResize).observe(this.playfieldWrap);
    }
    window.addEventListener('resize', doResize);
  }

  _setupInstallPrompt() {
    const btn = document.getElementById('btnInstall');
    const hint = document.getElementById('installHint');
    if (!btn) return;

    const standalone = window.matchMedia('(display-mode: standalone)').matches
      || window.navigator.standalone === true;
    if (standalone) return;

    // iOS Safari never fires beforeinstallprompt, so show the manual hint instead
    const isIos = /iP(hone|ad|od)/.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (isIos) {
      if (hint) hint.hidden = false;
      return;
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstall = e;
      btn.hidden = false;
    });

    window.addEventListener('appinstalled', () => {
      this.deferredInstall = null;
      btn.hidden = true;
      if (hint) hint.hidden = true;
      this.showToast('Prism Shift installed');
    });

    btn.addEventListener('click', async () => {
      if (!this.deferredInstall) return;
      btn.hidden = true;
      this.deferredInstall.prompt();
      try {
        await this.deferredInstall.userChoice;
      } catch {}
      this.deferredInstall = null;
    });
  }

  _maybeShowTutorial() {
    if (this.tutorialSeen) return;
    if (document.getElementById('titleOverlay').classList.contains('open')) return;
    // Let a mechanic intro finish first so the two cards never stack
    if (document.getElementById('mechanicOverlay').classList.contains('open')) {
      window.setTimeout(() => this._maybeShowTutorial(), 900);
      return;
    }
    this.tutorialStep = 0;
    this._showTutorialStep();
  }

  _showTutorialStep() {
    const step = TUTORIAL_STEPS[this.tutorialStep];
    if (!step) {
      this._finishTutorial();
      return;
    }
    const badge = document.getElementById('tutorialBadge');
    badge.textContent = step.glyph;
    badge.className = `mechanic-badge tone-${step.tone}`;
    document.getElementById('tutorialKicker').textContent =
      `How to play · ${this.tutorialStep + 1} of ${TUTORIAL_STEPS.length}`;
    document.getElementById('tutorialTitle').textContent = step.title;
    document.getElementById('tutorialBody').textContent = step.body;
    document.getElementById('tutorialDots').innerHTML = TUTORIAL_STEPS
      .map((_, i) => `<i class="${i === this.tutorialStep ? 'on' : ''}"></i>`)
      .join('');
    document.getElementById('btnTutorialNext').textContent =
      this.tutorialStep === TUTORIAL_STEPS.length - 1 ? 'Play' : 'Next';

    if (!document.getElementById('tutorialOverlay').classList.contains('open')) {
      this._openOverlay('tutorialOverlay');
    }
  }

  _advanceTutorial() {
    if (this.tutorialStep >= TUTORIAL_STEPS.length - 1) {
      this._finishTutorial();
      return;
    }
    this.tutorialStep++;
    this._showTutorialStep();
  }

  _finishTutorial() {
    this.tutorialSeen = true;
    localStorage.setItem(TUTORIAL_KEY, JSON.stringify({ done: true }));
    this._closeAllOverlays();
  }

  _bindUI() {
    document.querySelectorAll('[data-start-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        const mode = btn.getAttribute('data-start-mode');
        this._closeAllOverlays();
        this.startMode(mode);
      });
    });

    document.getElementById('btnModes').addEventListener('click', () => {
      this._renderLevelGrid();
      this._renderFieldGuide();
      this._openOverlay('modeDrawer');
    });
    document.getElementById('btnMechanicOk').addEventListener('click', () => this._closeAllOverlays());
    document.getElementById('btnTutorialNext').addEventListener('click', () => this._advanceTutorial());
    document.getElementById('btnTutorialSkip').addEventListener('click', () => this._finishTutorial());
    document.getElementById('btnCloseModes').addEventListener('click', () => this._closeAllOverlays());

    document.getElementById('btnSanctuary').addEventListener('click', () => {
      this.audio.unlock();
      this._renderSanctuary();
      this._openOverlay('sanctuaryOverlay');
    });
    document.getElementById('btnCloseSanctuary').addEventListener('click', () => this._closeAllOverlays());

    document.getElementById('btnLeaderboard').addEventListener('click', () => this._openLeaderboard());
    document.getElementById('btnCloseLb').addEventListener('click', () => this._closeAllOverlays());

    document.getElementById('btnMute').addEventListener('click', () => {
      this.audio.toggleMute();
      this._updateMuteIcon();
      if (!this.audio.muted && this.mode === 'zen') {
        this.audio.setZenDrone(true);
      }
    });

    document.getElementById('btnReset').addEventListener('click', () => {
      if (this.cascading) return;
      if (this.mode === 'blitz') {
        this.startMode('blitz');
      } else {
        this._setBoard(cloneBoard(this.initialBoard));
        this.showToast('Board reset');
      }
    });

    document.getElementById('btnUndo').addEventListener('click', () => this._undo());
    document.getElementById('btnSecondary').addEventListener('click', () => {
      if (this.mode === 'blitz') {
        this._skipBlitzBoard();
      } else {
        this._showHint();
      }
    });
    document.getElementById('btnShare').addEventListener('click', () => this._shareResult());

    document.querySelectorAll('[data-lb-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('[data-lb-tab]').forEach((t) => {
          t.classList.remove('active');
          t.setAttribute('aria-selected', 'false');
        });
        tab.classList.add('active');
        tab.setAttribute('aria-selected', 'true');
        this.lbTab = tab.getAttribute('data-lb-tab');
        this._loadLeaderboardData();
      });
    });

    document.getElementById('btnSaveHandle').addEventListener('click', async () => {
      const inp = document.getElementById('handleInput');
      const res = await this.lb.setHandle(inp.value);
      if (!res.ok) {
        this.showToast(res.error);
      } else {
        this.showToast(res.offline ? 'Handle saved locally' : `Handle saved: ${res.handle}`);
        this._loadLeaderboardData();
      }
    });

    document.getElementById('btnSyncOffline').addEventListener('click', async () => {
      const res = await this.lb.syncOfflineQueue();
      this.showToast(res.synced > 0 ? `Synced ${res.synced} run(s)` : 'Queue up to date');
      this._loadLeaderboardData();
    });

    document.getElementById('btnVictoryShare').addEventListener('click', () => this._shareResult());
    document.getElementById('btnVictoryLb').addEventListener('click', () => {
      this._closeAllOverlays();
      this._openLeaderboard();
    });
    document.getElementById('btnVictoryPrimary').addEventListener('click', () => {
      this._closeAllOverlays();
      if (this.mode === 'campaign') {
        const next = this.campaignLevelNum < CAMPAIGN_LEVELS.length ? this.campaignLevelNum + 1 : 1;
        this.loadCampaignLevel(next, true);
      } else if (this.mode === 'blitz') {
        this.startMode('blitz');
      } else if (this.mode === 'daily') {
        this.startMode('campaign');
      } else if (this.mode === 'zen') {
        this.zenIndex++;
        this._setBoard(generateZenBoard(this.zenSeed, this.zenIndex));
      }
    });

    // Escape closes any open dialog (the splash has nothing to return to)
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (document.getElementById('titleOverlay').classList.contains('open')) return;
      if (document.querySelector('.overlay.open')) this._closeAllOverlays();
    });

    document.querySelectorAll('.overlay').forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay && !overlay.classList.contains('overlay-splash')) {
          this._closeAllOverlays();
        }
      });
    });
  }

  _bindCanvasGestures() {
    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.audio.unlock();
      if (this.inputLocked || this.cascading) return;

      const cell = this.renderer.screenToCell(e.clientX, e.clientY);
      this.pointer = {
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        cell,
        moved: false,
        slid: false,
        xrayShown: false
      };
      this.canvas.setPointerCapture(e.pointerId);

      clearTimeout(this.xrayTimer);
      this.xrayTimer = setTimeout(() => {
        if (this.pointer && !this.pointer.moved && !this.pointer.slid) {
          this.pointer.xrayShown = true;
          this.renderer.xrayActive = true;
          this.audio.vibrate(10);
        }
      }, 300);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.pointer || e.pointerId !== this.pointer.id) return;
      const dx = e.clientX - this.pointer.startX;
      const dy = e.clientY - this.pointer.startY;
      const dist = Math.hypot(dx, dy);

      if (dist > 10 && !this.pointer.moved) {
        this.pointer.moved = true;
        clearTimeout(this.xrayTimer);
      }

      if (this.pointer.xrayShown || this.pointer.slid || !this.pointer.cell) return;

      const { r, c } = this.pointer.cell;
      const tile = this.board.grid[r]?.[c];
      if (!tile || tile.locked) return;

      const railInfo = findRailAt(this.board, r, c);
      if (!railInfo) return;

      const axis = railInfo.track.axis;
      const primaryDelta = axis === 'H' ? dx : dy;
      const stepThresh = this.renderer.cellSize * 0.36;
      const maxClamp = this.renderer.cellSize * 0.85;

      const clamped = Math.max(-maxClamp, Math.min(maxClamp, primaryDelta));
      this.renderer.dragPreview = {
        r,
        c,
        axis,
        dx: axis === 'H' ? clamped : 0,
        dy: axis === 'V' ? clamped : 0
      };

      if (Math.abs(primaryDelta) >= stepThresh) {
        const dir = primaryDelta > 0 ? 1 : -1;
        this._trySlide(r, c, dir);
        this.pointer.slid = true;
        this.renderer.dragPreview = null;
      }
    });

    const endPointer = (e) => {
      if (!this.pointer || e.pointerId !== this.pointer.id) return;
      clearTimeout(this.xrayTimer);
      this.renderer.dragPreview = null;

      const wasXray = this.pointer.xrayShown;
      this.renderer.xrayActive = false;

      if (!wasXray && !this.pointer.slid && !this.pointer.moved && this.pointer.cell) {
        const { r, c } = this.pointer.cell;
        this._tryRotate(r, c);
      }
      this.pointer = null;
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);
  }

  _updateMuteIcon() {
    const btn = document.getElementById('btnMute');
    const on = document.getElementById('iconSoundOn');
    const off = document.getElementById('iconSoundOff');
    btn.setAttribute('aria-pressed', String(this.audio.muted));
    btn.classList.toggle('muted', this.audio.muted);
    on.style.display = this.audio.muted ? 'none' : 'block';
    off.style.display = this.audio.muted ? 'block' : 'none';
  }

  _refreshDailyDesc() {
    const today = getUTCDateKey();
    const done = this.dailyState.lastDate === today ? 'Completed ✓' : `UTC #${today}`;
    document.getElementById('dailyTitleDesc').textContent = `${done} · Streak ${this.dailyState.streak}`;
  }

  _initOverlayA11y() {
    document.querySelectorAll('.overlay').forEach((el) => {
      const isOpen = el.classList.contains('open');
      el.inert = !isOpen;
      el.setAttribute('aria-hidden', String(!isOpen));
    });
  }

  _openOverlay(id) {
    this._lastFocus = document.activeElement;
    const el = document.getElementById(id);
    el.classList.add('open');
    el.inert = false;
    el.setAttribute('aria-hidden', 'false');
    const focusTarget = el.querySelector('.dock-btn.primary, .cta, .mode-card, .icon-btn');
    if (focusTarget) focusTarget.focus({ preventScroll: true });
  }

  _closeAllOverlays() {
    const closedIntro = document.getElementById('mechanicOverlay').classList.contains('open');
    document.querySelectorAll('.overlay.open').forEach((el) => {
      el.classList.remove('open');
      el.inert = true;
      el.setAttribute('aria-hidden', 'true');
    });
    if (this._lastFocus && typeof this._lastFocus.focus === 'function') {
      this._lastFocus.focus({ preventScroll: true });
    }
    this._lastFocus = null;

    if (closedIntro) {
      this.introOpen = false;
      this.pendingMechanics.shift();
      // Let the card fade out before the next one slides in
      window.setTimeout(() => this._showNextMechanicIntro(), 260);
    }
  }

  async _fetchGhostRival() {
    try {
      const data = await this.lb.fetchLeaderboard('blitz', 'all');
      if (data.entries && data.entries.length > 0) {
        const top = data.entries.find((e) => e.playerId !== this.lb.playerId) || data.entries[0];
        this.ghostRival = { handle: top.handle, score: top.score };
      }
    } catch {
      this.ghostRival = { handle: 'MeredithBot', score: 1200 };
    }
    this._updateGhostRivalBar();
  }

  _updateGhostRivalBar() {
    const bar = document.getElementById('ghostRivalBar');
    if (this.mode !== 'blitz') {
      bar.style.display = 'none';
      return;
    }
    bar.style.display = 'block';
    if (this.blitzScore > this.ghostRival.score) {
      bar.classList.add('ahead');
      bar.textContent = `👑 PASSING ${this.ghostRival.handle.toUpperCase()} (${this.ghostRival.score})`;
    } else {
      bar.classList.remove('ahead');
      bar.textContent = `RIVAL: ${this.ghostRival.handle} (${this.ghostRival.score.toLocaleString()})`;
    }
  }

  startMode(mode) {
    this.mode = mode;
    this.blitzActive = false;
    this.appShell.classList.remove('blitz-urgent');
    document.getElementById('blitzBarWrap').classList.remove('active');
    document.getElementById('ghostRivalBar').style.display = 'none';
    this.audio.setZenDrone(mode === 'zen');

    if (mode === 'campaign') {
      this.loadCampaignLevel(this.campaignLevelNum || this._getHighestUnlockedLevel(), true);
      this._maybeShowTutorial();
    } else if (mode === 'blitz') {
      this.blitzTime = 60.0;
      this.blitzScore = 0;
      this.blitzBoardsCleared = 0;
      this.blitzComboIdx = 0;
      this.blitzMaxCombo = 1;
      this.blitzRunSeed = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      this.blitzStartWallMs = performance.now();
      this.blitzLastTickSec = 10;
      this.blitzActive = true;
      document.getElementById('blitzBarWrap').classList.add('active');
      this._fetchGhostRival();
      this._setBoard(generateBlitzBoard(this.blitzRunSeed, 0, false));
    } else if (mode === 'daily') {
      this._setBoard(generateDailyBoard(getUTCDateKey()));
    } else if (mode === 'zen') {
      this.zenIndex = 0;
      this.zenCleared = 0;
      this._setBoard(generateZenBoard(this.zenSeed, 0));
    }
    this._updateSecondaryButton();
  }

  loadCampaignLevel(num, unlockAudio = true) {
    this.mode = 'campaign';
    this.blitzActive = false;
    this.appShell.classList.remove('blitz-urgent');
    document.getElementById('blitzBarWrap').classList.remove('active');
    document.getElementById('ghostRivalBar').style.display = 'none';
    this.audio.setZenDrone(false);
    this.campaignLevelNum = Math.max(1, Math.min(CAMPAIGN_LEVELS.length, num));
    if (unlockAudio) this.audio.unlock();
    this._setBoard(getCampaignLevel(this.campaignLevelNum));
    this._updateSecondaryButton();
  }

  _setBoard(board) {
    this.board = cloneBoard(board);
    this.initialBoard = cloneBoard(board);
    this.undoStack = [];
    this.moves = 0;
    this.lockTimer = 0;
    this.cascading = false;
    this.inputLocked = false;
    this.prevSatisfiedCount = 0;
    this.renderer.resetAnimations();
    this._recompute();
    this._queueMechanicIntros(this.board);
  }

  /** Show a one-time card the first time a board introduces a new mechanic. */
  _queueMechanicIntros(board) {
    if (this.mode !== 'campaign') {
      // Intros are campaign-only; a timed mode must never be interrupted
      this.pendingMechanics = [];
      return;
    }
    const fresh = detectMechanics(board).filter((id) => {
      const mechanic = MECHANICS.find((m) => m.id === id);
      if (!mechanic || mechanic.base) return false;
      return !this.mechanicsSeen[id] && !this.pendingMechanics.includes(id);
    });
    if (fresh.length > 0) this.pendingMechanics.push(...fresh);
    this._showNextMechanicIntro();
  }

  _showNextMechanicIntro() {
    if (this.introOpen || this.pendingMechanics.length === 0) return;
    if (this.mode !== 'campaign') return;
    // Never cover the title screen: the queued card waits until Play is tapped
    if (document.getElementById('titleOverlay').classList.contains('open')) return;

    const mechanic = MECHANICS.find((m) => m.id === this.pendingMechanics[0]);
    if (!mechanic) {
      this.pendingMechanics.shift();
      this._showNextMechanicIntro();
      return;
    }

    this.mechanicsSeen[mechanic.id] = true;
    localStorage.setItem(SEEN_KEY, JSON.stringify(this.mechanicsSeen));

    const badge = document.getElementById('mechanicBadge');
    badge.textContent = mechanic.glyph;
    badge.className = `mechanic-badge tone-${mechanic.tone}`;
    document.getElementById('mechanicKicker').textContent = `New mechanic · Level ${mechanic.level}`;
    document.getElementById('mechanicTitle').textContent = mechanic.name;
    document.getElementById('mechanicRule').textContent = mechanic.rule;

    this.introOpen = true;
    this._openOverlay('mechanicOverlay');
  }

  _pushUndo() {
    this.undoStack.push({
      board: cloneBoard(this.board),
      moves: this.moves
    });
    document.getElementById('btnUndo').disabled = false;
  }

  _undo() {
    if (this.undoStack.length === 0 || this.cascading || this.inputLocked) return;
    const prev = this.undoStack.pop();
    this.board = prev.board;
    this.moves = prev.moves;
    this.audio.playRotate();
    this._recompute();
  }

  _afterPlayerMove() {
    const scurried = stepReactiveCritters(this.board);
    if (scurried.length > 0) {
      this.audio.playScurry();
      for (const s of scurried) {
        this.renderer.triggerTileBounce(s.tile);
      }
      this.showToast('Kenneth scurried!');
    }
    this._recompute();
  }

  _tryRotate(r, c) {
    const tile = this.board.grid[r]?.[c];
    if (!tile) return;
    if (tile.locked || !canRotateTile(tile)) {
      this.audio.playLockedTap();
      return;
    }
    this._pushUndo();
    if (rotateTile(this.board, r, c)) {
      this.moves++;
      this.renderer.triggerTileBounce(tile);
      this.audio.playRotate();
      this._afterPlayerMove();
    }
  }

  _trySlide(r, c, delta) {
    const tile = this.board.grid[r]?.[c];
    if (!tile || tile.locked) {
      this.audio.playLockedTap();
      return;
    }
    const snapshot = cloneBoard(this.board);
    const res = slideTile(this.board, r, c, delta);
    if (res.moved) {
      this.undoStack.push({ board: snapshot, moves: this.moves });
      this.moves++;
      this.renderer.triggerTileBounce(tile);
      this.audio.playSlide();
      this._afterPlayerMove();
    } else {
      this.audio.playLockedTap();
    }
  }

  _recompute() {
    this.sim = simulateBoard(this.board);
    const satCount = this.sim.receptorStates.filter((r) => r.satisfied).length;
    if (satCount > this.prevSatisfiedCount && !this.sim.allSatisfied) {
      this.audio.playBeamLock();
    }
    this.prevSatisfiedCount = satCount;

    if (!this.sim.allSatisfied) {
      this.lockTimer = 0;
      this.renderer.lockProgress = 0;
    }

    this._updateHUD();
    this._updateReceptorBar();
  }

  _updateSecondaryButton() {
    const btn = document.getElementById('btnSecondary');
    if (this.mode === 'blitz') {
      btn.textContent = 'Skip −5s';
      btn.classList.remove('primary');
      btn.classList.add('danger');
    } else {
      btn.textContent = 'Hint';
      btn.classList.remove('danger');
      btn.classList.add('primary');
    }
  }

  _updateHUD() {
    // Blitz redraws the timer every frame; only rebuild the pill ~10x per second.
    const hudKey = this.mode === 'blitz'
      ? `${Math.ceil(this.blitzTime * 10)}|${this.blitzScore}|${this.blitzComboIdx}|${this.blitzBoardsCleared}|${this.moves}|${this.undoStack.length}`
      : null;
    if (hudKey !== null && hudKey === this._hudKey) return;
    this._hudKey = hudKey;

    const { hudModeLabel: modeLabel, statusPill, statusPrimary, hintCaption: hintCap } = this.els;
    this.els.btnUndo.disabled = this.undoStack.length === 0;
    const splashLevel = document.getElementById('splashLevel');

    if (this.mode === 'campaign') {
      modeLabel.textContent = `Lv ${this.board.id} · ${this.board.name}`;
      statusPrimary.innerHTML = `Moves ${this.moves} <span aria-hidden="true">/</span> par ${this.board.par}`;
      statusPill.classList.remove('urgent-text');
      hintCap.textContent = this.board.hintText || 'Tap to rotate · Swipe rails · Hold for X-Ray';
      if (splashLevel) splashLevel.textContent = String(this.board.id);
    } else if (this.mode === 'daily') {
      modeLabel.textContent = `Daily · ${this.board.dateKey}`;
      statusPrimary.innerHTML = `Moves ${this.moves} <span aria-hidden="true">/</span> par ${this.board.par}`;
      statusPill.classList.remove('urgent-text');
      hintCap.textContent = `Daily streak ${this.dailyState.streak} · Hold for X-Ray`;
    } else if (this.mode === 'zen') {
      modeLabel.textContent = `Zen flow · #${this.zenIndex + 1}`;
      statusPrimary.innerHTML = `Cleared ${this.zenCleared}`;
      statusPill.classList.remove('urgent-text');
      hintCap.textContent = 'No timers · Ambient drone · Hold for X-Ray';
    } else if (this.mode === 'blitz') {
      const mult = [1, 2, 3, 5][this.blitzComboIdx];
      modeLabel.textContent = `Blitz · board #${this.blitzBoardsCleared + 1}`;
      statusPrimary.innerHTML = `<span class="timer-val">${this.blitzTime.toFixed(1)}s</span> · ${this.blitzScore} <span class="combo-chip">${mult}x</span>`;
      statusPill.classList.toggle('urgent-text', this.blitzTime <= 10);
      this._updateGhostRivalBar();
      hintCap.textContent = this.board.goldenBerry
        ? '🍓 Golden berry: route a beam through it for 2x time'
        : `Par ${this.board.par} · +4s clear, +2s under par`;
    }
  }

  _updateReceptorBar() {
    const bar = document.getElementById('receptorBar');
    bar.innerHTML = '';
    for (const rs of this.sim.receptorStates) {
      const info = COLOR_INFO[rs.targetColor];
      const critter = getCritterName(rs.targetColor);
      const pill = document.createElement('div');
      pill.className = `receptor-pill ${rs.satisfied ? 'satisfied' : ''}`;
      pill.style.setProperty('--pill-color', info.hex);
      pill.style.setProperty('--pill-glow', info.glow);
      pill.innerHTML = `<span class="receptor-ring"></span><span>${critter} · ${info.name.toUpperCase()}${info.isMixed ? ` (${info.formula})` : ''}</span>`;
      bar.appendChild(pill);
    }
  }

  _showHint() {
    if (this.cascading || this.inputLocked) return;
    const res = solveBoardBFS(this.board, 15000);
    if (!res.solvable || !res.firstMove) {
      this.showToast('Reset board to return to optimal path');
      return;
    }
    this.renderer.hintTarget = {
      ...res.firstMove,
      expiresAt: performance.now() + 2600
    };
    this.showToast(res.firstMove.kind === 'slide' ? 'Slide highlighted rail prism' : 'Rotate highlighted prism');
  }

  _skipBlitzBoard() {
    if (!this.blitzActive || this.cascading) return;
    this.blitzTime = Math.max(0, this.blitzTime - 5.0);
    this.blitzComboIdx = 0;
    this.audio.playSkip();
    if (this.blitzTime <= 0) {
      this._endBlitzRun();
      return;
    }
    this._setBoard(generateBlitzBoard(this.blitzRunSeed, this.blitzBoardsCleared + Math.floor(Math.random() * 1000) + 1, false));
    this.showToast('-5.0s · Combo reset');
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;

    if (this.blitzActive && !this.cascading) {
      this.blitzTime = Math.max(0, this.blitzTime - dt);
      const pct = Math.min(100, (this.blitzTime / 60.0) * 100);
      const fill = this.els.blitzBarFill;
      fill.style.width = `${pct}%`;
      fill.classList.toggle('urgent', this.blitzTime <= 10);
      this.appShell.classList.toggle('blitz-urgent', this.blitzTime <= 10);

      if (this.blitzTime <= 10 && this.blitzTime > 0) {
        const secCeil = Math.ceil(this.blitzTime);
        if (secCeil < this.blitzLastTickSec) {
          this.blitzLastTickSec = secCeil;
          this.audio.playBlitzTick(this.blitzTime);
        }
      } else {
        this.blitzLastTickSec = 10;
      }

      this._updateHUD();
      if (this.blitzTime <= 0) {
        this._endBlitzRun();
      }
    }

    if (this.sim && this.sim.allSatisfied && !this.cascading && !this.inputLocked) {
      const targetHold = this.mode === 'blitz' ? 0.3 : 0.6;
      this.lockTimer += dt;
      this.renderer.lockProgress = Math.min(1, this.lockTimer / targetHold);
      if (this.lockTimer >= targetHold) {
        this._triggerOverchargeCascade();
      }
    }

    if (this.board && this.sim) {
      this.renderer.render(this.board, this.sim, now);
    }

    requestAnimationFrame((t) => this._loop(t));
  }

  _isGoldenBerryCollected() {
    if (!this.board.goldenBerry) return false;
    const { r, c } = this.board.goldenBerry;
    for (let d = 0; d < 4; d++) {
      if (this.sim.inBeam[r][c][d] > 0 || this.sim.outBeam[r][c][d] > 0) return true;
    }
    return false;
  }

  async _triggerOverchargeCascade() {
    this.cascading = true;
    this.inputLocked = true;
    this.renderer.lockProgress = 1;

    this._rescueCrittersFromBoard();

    const flowMult = this.mode === 'blitz' ? [1, 2, 3, 5][this.blitzComboIdx] : 1;
    const energized = this.sim.energizedCells;
    const stepDelay = this.mode === 'blitz' ? 35 : 58;

    this.renderer.triggerShake(this.mode === 'blitz' ? 5 : 4, 0.25);
    this.renderer.spawnCelebrationBurst(this.sim.receptorStates);

    for (let i = 0; i < energized.length; i++) {
      const cell = energized[i];
      this.renderer.triggerCascadePop(cell.r, cell.c, cell.color);
      if (i % 2 === 0 || energized.length <= 8) {
        this.audio.playCascadeStep(i, flowMult);
      }
      await new Promise((r) => setTimeout(r, stepDelay));
    }

    await new Promise((r) => setTimeout(r, this.mode === 'blitz' ? 120 : 260));
    this.cascading = false;

    if (this.mode === 'blitz') {
      if (!this.blitzActive) return;
      const underPar = this.moves <= this.board.par;
      const gotBerry = this._isGoldenBerryCollected();
      let bonusTime = 4.0 + (underPar ? 2.0 : 0.0);
      if (gotBerry) {
        bonusTime *= 2;
        this.audio.playGoldenBerry();
      }
      this.blitzTime = Math.min(99.9, this.blitzTime + bonusTime);
      this.blitzBoardsCleared++;

      const mult = [1, 2, 3, 5][this.blitzComboIdx];
      const gained = (100 + (underPar ? 50 : 0)) * mult + (gotBerry ? 250 : 0);
      this.blitzScore += gained;
      this.blitzMaxCombo = Math.max(this.blitzMaxCombo, mult);
      this.blitzComboIdx = Math.min(3, this.blitzComboIdx + 1);

      const nextMult = [1, 2, 3, 5][this.blitzComboIdx];
      const spawnBerry = nextMult >= 5 || (nextMult >= 3 && this.blitzBoardsCleared % 3 === 0);

      this.showToast(
        gotBerry
          ? `🍓 FEVER BERRY! +${gained} pts · +${bonusTime.toFixed(1)}s!`
          : `+${gained} pts · +${bonusTime.toFixed(1)}s${underPar ? ' (UNDER PAR!)' : ''}`
      );
      this._setBoard(generateBlitzBoard(this.blitzRunSeed, this.blitzBoardsCleared, spawnBerry));
      return;
    }

    if (this.mode === 'zen') {
      this.zenCleared++;
      this.zenIndex++;
      this.showToast(`Zen Flow #${this.zenCleared} complete`);
      this._setBoard(generateZenBoard(this.zenSeed, this.zenIndex));
      return;
    }

    if (this.mode === 'campaign') {
      const stars = this.moves <= this.board.par ? 3 : this.moves <= this.board.par + 2 ? 2 : 1;
      const prev = this.campaignStars[this.campaignLevelNum] || 0;
      this.campaignStars[this.campaignLevelNum] = Math.max(prev, stars);
      localStorage.setItem(CAMPAIGN_SAVE_KEY, JSON.stringify(this.campaignStars));
      this._showVictoryModal({
        title: `LEVEL ${this.campaignLevelNum} CLEARED`,
        subtitle: this.board.name,
        stars,
        stats: [
          { label: 'MOVES', value: `${this.moves}` },
          { label: 'PAR', value: `${this.board.par}` }
        ],
        primaryLabel: this.campaignLevelNum < CAMPAIGN_LEVELS.length ? 'Next level' : 'Replay campaign',
        showLeaderboard: false
      });
      return;
    }

    if (this.mode === 'daily') {
      const today = getUTCDateKey();
      const stars = this.moves <= this.board.par ? 3 : this.moves <= this.board.par + 2 ? 2 : 1;
      // A shared link can open an older daily; that replay must not touch today's streak
      if (this.board.dateKey === today) {
        if (this.dailyState.lastDate !== today) {
          const yest = getUTCDateKey(Date.now() - 86400000);
          this.dailyState.streak = this.dailyState.lastDate === yest ? this.dailyState.streak + 1 : 1;
          this.dailyState.lastDate = today;
        }
        this.dailyState.bestMoves = this.dailyState.bestMoves
          ? Math.min(this.dailyState.bestMoves, this.moves)
          : this.moves;
        localStorage.setItem(DAILY_SAVE_KEY, JSON.stringify(this.dailyState));
        this._refreshDailyDesc();

        this.lb.submitScore({
          mode: 'daily',
          score: this.dailyState.streak,
          boardsCleared: 1,
          maxCombo: 1,
          durationMs: Math.max(1000, this.moves * 1200)
        });
      }

      this._showVictoryModal({
        title: `DAILY #${today}`,
        subtitle: `Daily Streak: ${this.dailyState.streak} day${this.dailyState.streak === 1 ? '' : 's'}`,
        stars,
        stats: [
          { label: 'MOVES', value: `${this.moves} / ${this.board.par}` },
          { label: 'STREAK', value: `${this.dailyState.streak}` }
        ],
        primaryLabel: 'Play campaign',
        showLeaderboard: true
      });
    }
  }

  async _endBlitzRun() {
    this.blitzActive = false;
    this.inputLocked = true;
    this.appShell.classList.remove('blitz-urgent');

    const durationMs = Math.max(60000, Math.round(performance.now() - this.blitzStartWallMs));
    const avgTime = this.blitzBoardsCleared > 0
      ? `${(durationMs / 1000 / this.blitzBoardsCleared).toFixed(1)}s`
      : '—';

    const submitRes = await this.lb.submitScore({
      mode: 'blitz',
      score: this.blitzScore,
      boardsCleared: this.blitzBoardsCleared,
      maxCombo: this.blitzMaxCombo,
      durationMs
    });

    const subText = submitRes.ok
      ? (submitRes.personalBest ? `Global Rank #${submitRes.personalBest.rank} · Submitted` : 'Submitted to Global Blitz Leaderboard')
      : (submitRes.queued ? 'Offline — score queued for automatic sync' : 'Run complete');

    this._showVictoryModal({
      title: 'BLITZ COMPLETE',
      subtitle: subText,
      stars: 0,
      stats: [
        { label: 'FINAL SCORE', value: this.blitzScore.toLocaleString() },
        { label: 'BOARDS CLEARED', value: `${this.blitzBoardsCleared}` },
        { label: 'MAX FLOW', value: `${this.blitzMaxCombo}x` },
        { label: 'AVG SOLVE', value: avgTime }
      ],
      primaryLabel: 'Play again',
      showLeaderboard: true
    });
  }

  _showVictoryModal({ title, subtitle, stars, stats, primaryLabel, showLeaderboard }) {
    document.getElementById('victoryTitle').textContent = title;
    document.getElementById('victorySub').textContent = subtitle;
    const starsEl = document.getElementById('victoryStars');
    if (stars > 0) {
      starsEl.style.display = 'flex';
      starsEl.innerHTML = Array.from({ length: 3 }, (_, i) =>
        `<span class="star${i < stars ? '' : ' empty'}">★</span>`
      ).join('');
    } else {
      starsEl.style.display = 'none';
    }
    const statsEl = document.getElementById('victoryStats');
    statsEl.innerHTML = stats
      .map((s) => `<div class="stat-box"><span class="stat-label">${s.label}</span><span class="stat-value">${s.value}</span></div>`)
      .join('');

    document.getElementById('btnVictoryPrimary').textContent = primaryLabel;
    document.getElementById('btnVictoryLb').style.display = showLeaderboard ? 'block' : 'none';
    this._openOverlay('victoryModal');
  }

  _renderSanctuary() {
    const grid = document.getElementById('sanctuaryGrid');
    grid.innerHTML = '';
    let unlockedCount = 0;

    for (const c of SANCTUARY_ROSTER) {
      const state = this.sanctuary[c.id] || { unlocked: false, pets: 0 };
      if (state.unlocked) unlockedCount++;
      const isAvatar = this.lb.avatar === c.id;

      const card = document.createElement('div');
      card.className = `critter-card ${state.unlocked ? 'unlocked' : 'locked'} ${isAvatar ? 'avatar-selected' : ''}`;
      card.innerHTML = `
        <div class="critter-emoji">${c.emoji}</div>
        <div class="critter-name">${c.name}</div>
        <div class="critter-role">${state.unlocked ? c.role : 'Locked'}</div>
        <div class="critter-pets">${state.unlocked ? `💗 ${state.pets}` : '🔒 Rescue'}</div>
        ${state.unlocked ? `<button class="avatar-pill-btn">${isAvatar ? 'AVATAR ✓' : 'USE AVATAR'}</button>` : ''}
      `;

      if (state.unlocked) {
        card.addEventListener('click', (e) => {
          if (e.target.classList.contains('avatar-pill-btn')) {
            e.stopPropagation();
            this.lb.setAvatar(c.id);
            this.audio.playBeamLock();
            this._renderSanctuary();
            this.showToast(`${c.name} set as Leaderboard Avatar!`);
            return;
          }
          this.sanctuary[c.id].pets++;
          this._saveSanctuary();
          this.audio.playCritterVoice(c.id);
          card.querySelector('.critter-pets').textContent = `💗 ${this.sanctuary[c.id].pets}`;
        });
      }
      grid.appendChild(card);
    }

    document.getElementById('sanctuaryStats').textContent = `Rescued: ${unlockedCount} / ${SANCTUARY_ROSTER.length}`;
  }

  _renderFieldGuide() {
    const list = document.getElementById('fieldGuide');
    if (!list || list.childElementCount > 0) return;
    list.innerHTML = MECHANICS.map((m) => `
      <li class="fg-row tone-${m.tone}">
        <span class="fg-glyph" aria-hidden="true">${m.glyph}</span>
        <span class="fg-body">
          <span class="fg-name">${m.name}<span class="fg-lv">LV ${m.level}</span></span>
          <span class="fg-rule">${m.rule}</span>
        </span>
      </li>
    `).join('');
  }

  _renderLevelGrid() {
    const grid = document.getElementById('levelGrid');
    grid.innerHTML = '';
    const unlocked = this._getHighestUnlockedLevel();
    document.getElementById('campaignProgressLabel').textContent = `Level ${this.campaignLevelNum} / ${CAMPAIGN_LEVELS.length}`;
    document.getElementById('dailyStreakBadge').textContent = `Daily Streak: ${this.dailyState.streak}`;

    for (const lv of CAMPAIGN_LEVELS) {
      const stars = this.campaignStars[lv.id] || 0;
      const isLocked = lv.id > unlocked;
      const btn = document.createElement('button');
      btn.className = `lv-tile ${lv.id === this.campaignLevelNum && this.mode === 'campaign' ? 'active' : ''} ${stars > 0 ? 'done' : ''} ${isLocked ? 'locked' : ''}`;
      btn.innerHTML = `<span>${lv.id}</span><span class="lv-stars">${isLocked ? '🔒' : stars > 0 ? '★'.repeat(stars) : ''}</span>`;
      btn.setAttribute('aria-label', isLocked
        ? `Level ${lv.id}, locked`
        : `Level ${lv.id}${stars > 0 ? `, ${stars} of 3 stars` : ', unlocked'}`);
      btn.setAttribute('aria-disabled', String(isLocked));
      btn.addEventListener('click', () => {
        if (isLocked) {
          this.audio.playLockedTap();
          this.showToast(`Clear level ${unlocked} to unlock level ${lv.id}`);
          return;
        }
        this._closeAllOverlays();
        this.loadCampaignLevel(lv.id, true);
      });
      grid.appendChild(btn);
    }
  }

  async _openLeaderboard() {
    document.getElementById('handleInput').value = this.lb.handle;
    this._openOverlay('leaderboardOverlay');
    await this.lb.syncOfflineQueue();
    await this._loadLeaderboardData();
  }

  async _loadLeaderboardData() {
    const listEl = document.getElementById('lbList');
    const rankEl = document.getElementById('lbPersonalRank');
    const syncEl = document.getElementById('lbSyncStatus');
    listEl.innerHTML = '<div class="lb-empty">Loading rankings…</div>';

    const [mode, period] = this.lbTab === 'blitz-week'
      ? ['blitz', 'weekly']
      : this.lbTab === 'blitz-daily'
        ? ['blitz', 'daily']
        : this.lbTab === 'daily-all'
          ? ['daily', 'all']
          : ['blitz', 'all'];

    const qLen = this.lb.getQueueLength();
    try {
      const data = await this.lb.fetchLeaderboard(mode, period);
      syncEl.textContent = qLen > 0 ? `${qLen} queued` : 'Online';
      rankEl.textContent = data.personalBest
        ? `Your best: ${data.personalBest.score.toLocaleString()} · #${data.personalBest.rank} of ${data.totalPlayers || '?'}`
        : 'No run recorded yet';

      if (!data.entries || data.entries.length === 0) {
        listEl.innerHTML = '<div class="lb-empty">No scores recorded yet.<br />Set the benchmark!</div>';
        return;
      }

      listEl.innerHTML = data.entries.map((entry) => {
        const isMe = entry.playerId === this.lb.playerId;
        const avatarEmoji = AVATAR_BADGES[entry.avatar] || '🦎';
        const meta = mode === 'daily'
          ? `${entry.boardsCleared} solved`
          : `${entry.boardsCleared} bd · ${entry.maxCombo}x`;
        const val = mode === 'daily' ? `${entry.score}🔥` : entry.score.toLocaleString();
        return `
          <div class="lb-row ${isMe ? 'me' : ''}">
            <span class="lb-rank">#${entry.rank}</span>
            <span class="lb-handle">${avatarEmoji} ${this._esc(entry.handle)}${isMe ? ' <span class="lb-pb">PB</span>' : ''}</span>
            <span class="lb-meta">${meta}</span>
            <span class="lb-score">${val}</span>
          </div>
        `;
      }).join('');
    } catch {
      syncEl.textContent = qLen > 0 ? `Offline (${qLen} queued)` : 'Offline';
      rankEl.textContent = 'Personal Rank: Offline';
      listEl.innerHTML = '<div class="lb-empty">Leaderboard server unreachable.<br />Scores queue locally and sync later.</div>';
    }
  }

  _esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  _buildShareText() {
    if (this.mode === 'daily') {
      const stars = this.moves <= this.board.par ? '⭐⭐⭐' : this.moves <= this.board.par + 2 ? '⭐⭐' : '⭐';
      return `PRISM SHIFT by OJDub • Daily #${this.board.dateKey} | ⚡ ${this.moves}/${this.board.par} Moves | ${stars}`;
    }
    if (this.mode === 'blitz') {
      return `PRISM SHIFT by OJDub • Blitz ${this.blitzScore.toLocaleString()} pts | ⚡ ${this.blitzBoardsCleared} Boards | 🔥 ${this.blitzMaxCombo}x Flow`;
    }
    if (this.mode === 'zen') {
      return `PRISM SHIFT by OJDub • Zen Flow | ✨ ${this.zenCleared} Boards Cleared`;
    }
    const stars = this.moves <= this.board.par ? '⭐⭐⭐' : this.moves <= this.board.par + 2 ? '⭐⭐' : '⭐';
    return `PRISM SHIFT by OJDub • Lv ${this.campaignLevelNum} ${this.board.name} | ⚡ ${this.moves}/${this.board.par} Moves | ${stars}`;
  }

  /** Content for the 1080x1080 share card, per mode. */
  _shareCardData() {
    const board = this.board;
    if (this.mode === 'campaign') {
      const stars = this.campaignStars[this.campaignLevelNum] || 0;
      return {
        accent: '#22EEFF',
        kicker: `Campaign · Level ${this.campaignLevelNum}`,
        title: board.name,
        subtitle: `${this.moves} moves · par ${board.par}`,
        stats: [
          { label: 'Moves', value: String(this.moves) },
          { label: 'Par', value: String(board.par) },
          { label: 'Stars', value: stars > 0 ? '★'.repeat(stars) : '—' }
        ],
        footer: `Level ${this.campaignLevelNum} of ${CAMPAIGN_LEVELS.length}`
      };
    }
    if (this.mode === 'daily') {
      const dateKey = board.dateKey || getUTCDateKey();
      return {
        accent: '#FFE14D',
        kicker: `Daily · ${dateKey}`,
        title: 'Daily Seed',
        subtitle: `${this.moves} moves · par ${board.par}`,
        stats: [
          { label: 'Moves', value: String(this.moves) },
          { label: 'Par', value: String(board.par) },
          { label: 'Streak', value: String(this.dailyState.streak) }
        ],
        footer: `Day streak: ${this.dailyState.streak}`
      };
    }
    if (this.mode === 'blitz') {
      return {
        accent: '#FF4D9D',
        kicker: 'Countdown Blitz',
        title: this.blitzScore.toLocaleString(),
        subtitle: `${this.blitzBoardsCleared} boards cleared`,
        stats: [
          { label: 'Boards', value: String(this.blitzBoardsCleared) },
          { label: 'Max flow', value: `${this.blitzMaxCombo}x` },
          { label: 'Time left', value: `${Math.max(0, this.blitzTime).toFixed(1)}s` }
        ],
        footer: '60 second speedrun'
      };
    }
    return {
      accent: '#2DFFAC',
      kicker: 'Zen Endless',
      title: `Flow #${this.zenCleared + 1}`,
      subtitle: 'No timers, just light',
      stats: [
        { label: 'Cleared', value: String(this.zenCleared) },
        { label: 'Par', value: String(board.par) }
      ],
      footer: 'Zen flow'
    };
  }

  async _buildShareImage() {
    try {
      const url = this._shareUrl();
      const shortLink = `${location.host}${url.search}`;
      const blob = await renderShareCard({ ...this._shareCardData(), url: shortLink });
      return new File([blob], 'prism-shift.jpg', { type: 'image/jpeg' });
    } catch {
      return null;
    }
  }

  async _shareResult() {
    const text = this._buildShareText();
    const url = this._shareUrl();
    const payload = { title: 'PRISM SHIFT by OJDub', text, url };
    const file = await this._buildShareImage();

    // Prefer the rich share (image attached), then text, then a saved PNG
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ ...payload, files: [file] });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    if (navigator.share) {
      try {
        await navigator.share(payload);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    if (file) {
      const objectUrl = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = `prism-shift-${this.mode}.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      this.showToast(file ? 'Card saved · link copied!' : 'Result + link copied!');
    } catch {
      this.showToast(file ? 'Card saved' : text);
    }
  }

  showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.remove('show'), 2300);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new PrismShiftApp();
});
