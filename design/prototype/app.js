// Wellspent: how the design behaves. A reference for look and behavior, not code to copy.
// Everything lives in memory with made-up sessions, and the clock runs 120 times too fast so you can watch one end.
//
// Short names in the state:
//   m       what the timer is doing: ready, focus, paused, breakReady, break, breakPaused
//   left    seconds left; len = this focus length, rest = this break length, once = a "just this once" length in minutes
//   done    sessions finished in this round
//   xs      sessions finished since the page opened (w = task, g = tag, l = minutes, a = start, in minutes after midnight)
//   notes   the living note for each task name; log = the copy saved with each finished session
//   lens    the presets (f = focus, b = short break, l = long break, n = sessions before the long break)
//   tray    the list of presets is open; edit = the one whose numbers are showing in it; sheet = notes open; zen = distraction-free; row = the open row in a list
//   day     which sample day is showing: usual, first (nothing ever finished), morning (nothing finished yet today), lost (sessions can't be loaded)
//   fix     names and tags you changed on finished sessions; gone = the ones you deleted
//   back    how many half years back the History grid is; side = the sidebar is open in a narrow window
//   gate    this tab doesn't have the timer: other (another tab does), stuck (that tab isn't answering), old (out of date), wait (an update is waiting)
//   word    the line under the card: save (nothing is being saved), late (the last session isn't saved yet), lost (the timer couldn't be restored), ended (the session ended after an hour on pause)
//   door    before you're in: welcome, wake, ask, sure, adding, full; signed = there's an account
//   popped  the pop-out is open; pNote, pTray = its own notes and presets, open or closed separately from the main window's
//   order   tag ids in order; quiet = tags unused for a month, tucked under "Show more"
// Open index.html?screen=NAME, and add &theme=dark for the dark theme or &speed=real for a real clock
const LATER = { start: 'Next session', notesWritten: true, task: 'Draw the app icon' };
const SCREENS = {
  ready: {},
  presets: { trayOpen: true, customPreset: true },
  'presets-edit': { trayOpen: true, customPreset: true, presetEdit: 'd' },
  'presets-many': { trayOpen: true, manyPresets: true },
  focus: { start: 'Focus' },
  notes: { start: 'Focus', notesWritten: true, notesOpen: true },
  'notes-tucked': { start: 'Focus', notesWritten: true },
  break: { start: 'Break', notesWritten: true },
  bare: { start: 'Focus', notesWritten: true, distractionFree: true },
  'bare-notes': { start: 'Focus', notesWritten: true, distractionFree: true, notesOpen: true },
  history: { ...LATER, view: 'History' },
  'history-note': { ...LATER, view: 'History', openSession: 'Today 1:40' },
  'history-ahead': { ...LATER, view: 'History', day: 'Day ahead' },
  'history-earlier': { ...LATER, view: 'History', lookBack: true },
  'history-first': { day: 'First visit', view: 'History' },
  'session-edit': { ...LATER, openSession: 'Today 1:40', pickTag: true },
  tag: { ...LATER, view: 'Tag' },
  'tag-new': { addingTag: true },
  'tag-pick': { pickTag: true },
  'tags-many': { manyTags: true },
  settings: { view: 'Settings' },
  'settings-blocked': { view: 'Settings', notify: 'Blocked' },
  'first-visit': { day: 'First visit' },
  'new-morning': { day: 'New morning' },
  'not-loading': { day: 'Not loading' },
  sidebar: { side: true },
  'stopped-early': { start: 'Stopped early', notesWritten: true },
  'stopped-late': { start: 'Stopped late', notesWritten: true },
  'length-once': { pickPreset: 'clock' },
  'break-once': { start: 'Break', notesWritten: true, pickPreset: 'clock' },
  'other-tab': { start: 'Focus', notesWritten: true, tab: 'Another' },
  'other-tab-stuck': { start: 'Focus', notesWritten: true, tab: 'Not answering' },
  'old-tab': { tab: 'Out of date' },
  updating: { tab: 'Updating' },
  'timer-tab-old': { start: 'Focus', notesWritten: true, tab: 'Timer out of date' },
  'timer-tab-old-done': { start: 'Break', notesWritten: true, tab: 'Timer out of date' },
  'tags-fixed': { start: 'Focus', notesWritten: true, tab: 'Timer out of date', pickTag: true },
  'tags-not-loading': { day: 'Not loading', task: 'Write landing page copy', pickTag: true },
  'not-saving': { notice: 'Not saving' },
  'not-saved-yet': { start: 'Break', notesWritten: true, notice: 'Not saved yet' },
  'not-restored': { notice: 'Not restored' },
  'ended-by-itself': { start: 'Next session', notesWritten: true, notice: 'Ended by itself' },
  'no-page': { view: 'Missing' },
  'tag-morning': { view: 'Tag', day: 'New morning' },
  'settings-not-loading': { view: 'Settings', day: 'Not loading' },
  'settings-old-tab': { view: 'Settings', tab: 'Out of date' },
  'settings-no-notifications': { view: 'Settings', notify: 'Unavailable' },
  // accounts, for phase 3
  welcome: { account: 'Signed out' },
  'waking-up': { account: 'Waking up' },
  'first-sign-in': { account: 'First sign-in' },
  full: { account: 'Full' },
  account: { account: 'Signed in', view: 'Settings' },
  'account-delete': { account: 'Deleting', view: 'Settings' },
  privacy: { account: 'Signed in', view: 'Privacy' },
  'with-popout': { start: 'Focus', notesWritten: true, popout: 'Open' },
  popout: { start: 'Focus', notesWritten: true, popout: 'Alone' },
  'popout-ready': { popout: 'Alone' },
  'popout-presets': { popout: 'Alone', popPresets: true, customPreset: true },
  'popout-notes': { start: 'Focus', notesWritten: true, popout: 'Alone', popNotes: true },
  'popout-break': { start: 'Break', notesWritten: true, popout: 'Alone' },
  'popout-tall': { start: 'Focus', notesWritten: true, popout: 'Alone', popSize: '380x262' },
};

class Wellspent extends Screen {
  state = { m: null };
  // One living note per task. Each finished session keeps its own copy, but only if you wrote something during it.
  seed() {
    const p = this.props,
      st = p.start ?? 'Ready',
      T = 'Write landing page copy',
      gate = { Another: 'other', 'Not answering': 'stuck', 'Out of date': 'old', Updating: 'wait' }[p.tab] ?? '',
      door = { 'Signed out': 'welcome', 'First sign-in': 'ask', Full: 'full', 'Waking up': 'wake' }[p.account] ?? '';
    const stale = p.tab === 'Timer out of date' ? (st === 'Break' ? 'step' : 'new') : '',
      day =
        stale || gate === 'old' || gate === 'wait'
          ? 'lost'
          : ({ 'First visit': 'first', 'New morning': 'morning', 'Not loading': 'lost' }[p.day] ?? 'usual'),
      bare = day === 'first' || (day === 'lost' && !gate && !stale);
    const mine = 'Open with the name: time well spent.\n• Cut the second paragraph\n• Needs a screenshot of the timer';
    const log = {
      'Today 10:25': 'Stopped at page 96.\nStart with the diagram next time.',
      'Today 9:35': 'The browser draws the top strip, so start below it.\n• Still clips when zoomed in',
      'Today 9:05': 'The browser draws the top strip, so start below it.',
      'Sun 10:30': 'Bars for the week first, then the grid.',
      'Fri 10:10': 'Green for breaks, blue for focus.\nKeep the note on screen during the break.',
      'Jun 26 10:30': 'A timer, tags and a history.\nLeave accounts for later.',
    };
    const names = bare ? {} : { w: 'Wellspent app', r: 'Reading', a: 'Admin' },
      quiet = [];
    if (p.manyTags) {
      this.old().forEach(([id, name, , , rest]) => {
        names[id] = name;
        if (rest) quiet.push(id);
      });
    }
    const b = {
      len: 1500,
      rest: 300,
      big: false,
      done: day === 'usual' || stale ? 1 : 0,
      xs: [],
      live: false,
      pop: p.pickPreset ?? '',
      idle: false,
      title: p.task || (bare ? '' : day === 'morning' ? 'Read chapter 3' : T),
      notes: {},
      log: bare ? {} : log,
      day,
      ahead: p.day === 'Day ahead',
      trying: false,
      fix: {},
      edit: p.presetEdit ?? '',
      gone: [],
      back: p.lookBack ? 1 : 0,
      side: p.side ?? false,
      bell: { Off: 'off', Blocked: 'blocked', Unavailable: 'none' }[p.notify] ?? 'on',
      gate,
      stale,
      moving: false,
      word: { 'Not saving': 'save', 'Not saved yet': 'late', 'Not restored': 'lost', 'Ended by itself': 'ended' }[p.notice] ?? '',
      door,
      signed: p.account === 'Signed in' || p.account === 'Deleting',
      quit: p.account === 'Deleting',
      quitText: '',
      added: 0,
      zen: p.distractionFree ?? false,
      sheet: p.notesOpen ?? false,
      view:
        { History: 'history', Settings: 'settings', Tag: day === 'morning' ? 'tag:r' : 'tag:w', Missing: 'missing', Privacy: 'privacy' }[
          p.view
        ] ?? 'today',
      row: p.openSession ?? '',
      turn: 0,
      names,
      order: Object.keys(names),
      quiet,
      more: false,
      tag: bare && !(day === 'lost' && p.task) ? '' : day === 'morning' ? 'r' : 'w',
      tagPop: p.pickTag ? p.openSession || true : false,
      find: '',
      menu: false,
      adding: p.addingTag ?? false,
      draft: p.addingTag ? 'Piano' : '',
      toast: null,
      lens: [{ id: 'c', name: 'Pomodoro', f: 25, b: 5, l: 15, n: 4 }].concat(
        day === 'first' ? [] : [{ id: 's', name: 'Short', f: 15, b: 5, l: 15, n: 4 }],
        p.customPreset ? [{ id: 'd', name: 'Deep work', f: 50, b: 10, l: 30, n: 3 }] : [],
        p.manyPresets
          ? [
              ['e', 'Email', 20, 5, 15, 2],
              ['r', 'Reading', 30, 5, 20, 3],
              ['p', 'Piano practice', 25, 10, 20, 2],
              ['w', 'Writing', 45, 10, 25, 3],
              ['t', 'Study for the biology final', 40, 10, 30, 4],
              ['q', 'Planning', 15, 3, 10, 2],
            ].map(([id, name, f, b, l, n]) => ({ id, name, f, b, l, n }))
          : [],
      ),
      preset: p.usePreset || 'c',
      once: 0,
      typing: null,
      tray: p.trayOpen ?? false,
      popped: (p.popout ?? 'Closed') !== 'Closed',
      pNote: p.popNotes ?? false,
      pTray: p.popPresets ?? false,
      hint: null,
      chime: true,
      keys: true,
      theme: '',
    };
    if (st === 'Break' || st === 'Next session' || st === 'Stopped late') {
      if (p.notesWritten) log['Today 1:40'] = mine;
      return {
        ...b,
        m: st === 'Next session' ? 'ready' : 'breakReady',
        left: st === 'Next session' ? 1500 : 300,
        done: 2,
        xs: [{ w: T, g: 'w', l: st === 'Stopped late' || b.word === 'ended' ? 18 : 25, a: 820 }],
      };
    }
    if (p.notesWritten) b.notes[T] = mine;
    if (st === 'Stopped early')
      return {
        ...b,
        m: 'ready',
        left: 1500,
        toast: {
          text: "Sessions under 15 minutes aren't saved.",
          short: true,
          back: () => ({ m: 'paused', len: 1500, left: 984, live: false }),
        },
      };
    if (door === 'welcome') return { ...b, m: 'focus', len: 1500, left: 984, live: !this.calm() };
    const now = b.lens.find((x) => x.id === b.preset) ?? b.lens[0];
    return { ...b, m: st === 'Focus' ? 'focus' : 'ready', len: now.f * 60, left: st === 'Focus' ? 984 : now.f * 60 };
  }
  // sample tags for "many tags": id, name, minutes since July, last used, tucked away
  old() {
    return [
      ['d', 'Design', 365, 'December 10'],
      ['g', 'Writing', 260, 'December 4'],
      ['p', 'Piano', 195, 'November 28'],
      ['e', 'Spanish', 340, 'October 30', 1],
      ['t', 'Taxes', 125, 'October 14', 1],
      ['n', 'Garden', 90, 'September 27', 1],
      ['f', 'Fitness plan', 75, 'September 12', 1],
      ['j', 'Job search', 310, 'September 2', 1],
      ['v', 'Volunteering', 60, 'August 22', 1],
      ['h', 'Photo archive', 150, 'August 9', 1],
      ['k', 'Kitchen plans', 45, 'July 18', 1],
    ];
  }
  S() {
    return this.state.m ? this.state : { ...this.state, ...this.seed() };
  }
  put(p) {
    this.setState({ ...this.S(), ...p });
  }
  // in a tab that can't save any more, any change to the timer, its name or its note is something you could lose
  step() {
    if (this.S().stale === 'new') this.put({ stale: 'step' });
  }
  hm(m) {
    return (Math.floor(m / 60) % 12 || 12) + ':' + String(m % 60).padStart(2, '0');
  }
  at(s) {
    const x = s.xs[s.xs.length - 1];
    return x ? x.a + x.l + 5 : s.day === 'usual' ? 820 : 545;
  }
  calm() {
    return matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  cur(s) {
    return s.lens.find((x) => x.id === s.preset) ?? s.lens[0];
  }
  full(s) {
    return (s.once || this.cur(s).f) * 60;
  }
  componentDidMount() {
    this.moved = Date.now();
    this.t = setInterval(() => this.tick(), 100);
    this.key = (e) => this.shortcut(e);
    this.away = (e) => {
      const s = this.S();
      if (s.tray && !(e.target.closest && e.target.closest('.preset'))) this.put(this.shut(s));
      if ((s.pop || s.tagPop || s.menu) && !(e.target.closest && e.target.closest('[data-pop]'))) {
        if (s.pop === 'clock' && this.settleOnce) this.settleOnce();
        this.put({ pop: '', tagPop: false, menu: false, find: '' });
      }
    };
    // a window that gets wide enough shows the sidebar for good
    this.wider = () => {
      if (innerWidth >= 796 && this.S().side) this.put({ side: false });
    };
    window.addEventListener('resize', this.wider);
    document.addEventListener('keydown', this.key);
    document.addEventListener('pointerdown', this.away);
  }
  componentWillUnmount() {
    clearInterval(this.t);
    [this.gone, this.t1, this.t2, this.t3, this.t4, this.t5, this.t6, this.t7].forEach(clearTimeout);
    window.removeEventListener('resize', this.wider);
    document.removeEventListener('keydown', this.key);
    document.removeEventListener('pointerdown', this.away);
  }
  tick() {
    const s = this.S();
    if (!s.live || (s.m !== 'focus' && s.m !== 'break')) return;
    const left = s.left - (this.props.speed === 'Real time' || s.door ? 0.1 : 12);
    const idle = s.idle || (s.zen && Date.now() - this.moved > 3000);
    if (left > 0) return this.put({ left, idle });
    const c = this.cur(s);
    if (s.m === 'break') {
      const len = this.full(s);
      return this.put({ m: 'ready', len, left: len, live: false, idle: false, done: s.done % c.n });
    }
    this.finish(s, Math.round(s.len / 60));
  }
  // a session ends the same way whether the clock ran out or you stopped it at 15 minutes or more: it's saved, fills a dot and offers the break
  finish(s, l) {
    this.step();
    const c = this.cur(s),
      last = s.done >= c.n - 1;
    const what = s.title || 'Focus',
      a = this.at(s),
      rest = (last ? c.l : c.b) * 60,
      note = this.noteOf(s, what),
      fresh = note.trim() !== '' && note !== this.copyOf(s, what);
    this.put({
      m: 'breakReady',
      word: '',
      pop: '',
      tagPop: s.tagPop === true ? false : s.tagPop,
      find: s.tagPop === true ? '' : s.find,
      rest,
      big: last,
      once: 0,
      left: rest,
      live: false,
      idle: false,
      done: s.done + 1,
      fresh: true,
      snap: true,
      quiet: s.quiet.filter((x) => x !== s.tag),
      xs: s.xs.concat({ w: what, g: s.tag, l, a }),
      log: fresh ? { ...s.log, ['Today ' + this.hm(a)]: note } : s.log,
    });
    this.t1 = setTimeout(() => this.put({ snap: false }), 60);
    this.t2 = setTimeout(() => this.put({ fresh: false }), 700);
  }
  go() {
    this.step();
    const s = this.S();
    this.moved = Date.now();
    if (s.m === 'ready' || s.m === 'paused')
      return this.put({
        m: 'focus',
        live: true,
        pop: '',
        tray: false,
        pTray: false,
        ...(s.word === 'lost' || s.word === 'ended' ? { word: '' } : {}),
      });
    if (s.m === 'focus') return this.put({ m: 'paused', live: false });
    if (s.m === 'breakReady' || s.m === 'breakPaused') return this.put({ m: 'break', live: true, pop: '' });
    this.put({ m: 'breakPaused', live: false });
  }
  // from 15 minutes on, a stopped session counts. Before that nothing is saved, so the message offers a way back
  stop() {
    this.step();
    const s = this.S(),
      run = s.m === 'focus' || s.m === 'paused',
      did = Math.floor((s.len - s.left) / 60);
    if (run && did >= 15) return this.finish(s, did);
    const len = this.full(s),
      was = { m: 'paused', len: s.len, left: s.left, live: false };
    this.put({ m: 'ready', len, left: len, live: false, done: s.done % this.cur(s).n });
    if (run && s.left < s.len)
      this.say("Sessions under 15 minutes aren't saved.", (n) => (n.m === 'ready' ? { ...was, view: n.view, tray: false } : {}), true);
  }
  // ---- this tab doesn't have the timer: take it from the other tab, or reload
  passGate() {
    const g = this.S().gate;
    this.put({ moving: true });
    this.t7 = setTimeout(() => {
      const s = this.S();
      this.put({ moving: false, gate: '', turn: s.turn + 1, ...(g === 'old' ? { day: 'usual' } : {}) });
    }, 700);
  }
  // ---- accounts. Microsoft's own sign-in page comes between the first screen and the next
  enter() {
    this.put({ door: 'wake', live: false });
    this.t7 = setTimeout(() => this.put({ door: 'ask' }), 2200);
  }
  addAll() {
    this.put({ door: 'adding', added: 0 });
    const step = () => {
      const n = Math.min(412, this.S().added + 31);
      this.put({ added: n });
      this.t7 = setTimeout(n < 412 ? step : () => this.home(), n < 412 ? 90 : 450);
    };
    step();
  }
  home() {
    const { m, len, left, live } = this.seedAs('Usual', { start: 'Ready', account: '' });
    this.put({ door: '', signed: true, view: 'today', m, len, left, live, turn: this.S().turn + 1 });
  }
  leave(text) {
    const s = this.S();
    this.put({
      door: 'welcome',
      signed: false,
      quit: false,
      quitText: '',
      view: 'today',
      m: 'focus',
      len: 1500,
      left: 984,
      live: !this.calm(),
    });
    if (text) this.say(text);
  }
  // n counts days from December 28, 2025; back is how many half years ago the day falls
  days(s) {
    const none = s.day === 'first' || s.day === 'lost';
    const day = (id, n, name, list) => {
      const rows = list
        .map(([at, l, what, tag]) => {
          const key = id + ' ' + at;
          return { key, at, l, what, tag, ...s.fix[key] };
        })
        .filter((r) => !s.gone.includes(r.key));
      return { n, back: n < 182 ? 1 : 0, name, rows, sum: rows.reduce((m, r) => m + r.l, 0) };
    };
    const now = s.xs.map((x) => [this.hm(x.a), x.l, x.w, x.g]).reverse();
    return [
      day(
        'Today',
        358,
        'Today',
        s.day === 'usual'
          ? now.concat([
              ['1:10', 25, 'Choose the tag colors', 'w'],
              ['10:25', 25, 'Read chapter 4', 'r'],
              ['10:05', 15, 'Reply to emails', 'a'],
              ['9:35', 25, 'Fix the popout window', 'w'],
              ['9:05', 25, 'Fix the popout window', 'w'],
            ])
          : now,
      ),
    ].concat(
      none
        ? []
        : [
            day('Sun', 357, 'Yesterday', [
              ['11:00', 25, 'Read chapter 3', 'r'],
              ['10:30', 25, 'Sketch the History page', 'w'],
            ]),
            day('Sat', 356, 'Saturday, December 19', [
              ...(s.day === 'morning' ? [['11:20', 25, 'Read chapter 2', 'r']] : []),
              ['10:05', 15, 'Reply to emails', 'a'],
              ['9:45', 15, 'Plan the groceries', 'a'],
            ]),
            day('Fri', 355, 'Friday, December 18', [
              ['1:30', 25, 'Read chapter 2', 'r'],
              ['10:10', 25, 'Design the break screen', 'w'],
              ['9:40', 25, 'Pick the session lengths', 'w'],
              ['9:10', 25, 'Draw the sidebar icons', 'w'],
            ]),
            day('Jun 26', 180, 'Friday, June 26', [
              ['2:15', 25, 'Read chapter 9', 'r'],
              ['11:00', 25, 'List what the app needs', 'w'],
              ['10:30', 25, 'List what the app needs', 'w'],
            ]),
            day('Jun 25', 179, 'Thursday, June 25', [
              ['10:05', 25, 'Sketch the first timer', 'w'],
              ['9:40', 15, 'Reply to emails', 'a'],
            ]),
            day('Jun 23', 177, 'Tuesday, June 23', [
              ['1:10', 25, 'Read chapter 8', 'r'],
              ['9:20', 25, 'Compare timer apps', 'w'],
            ]),
          ],
      // saved before flying west: dated after today, so it goes by its own date
      s.ahead
        ? [
            day('Dec 22', 359, 'Tuesday, December 22', [
              ['6:10', 25, 'Read chapter 5', 'r'],
              ['5:40', 25, 'Plan the week', 'a'],
            ]),
          ]
        : [],
    );
  }
  // minutes and sessions for each day
  record(s, days) {
    const none = s.day === 'first' || s.day === 'lost',
      mins =
        '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 25 0 0 0 0 0 0 0 0 0 25 50 0 100 0 0 0 25 0 25 0 40 0 0 0 0 0 0 0 100 0 0 0 0 0 25 0 75 130 0 25 0 0 0 25 0 0 0 25 0 0 25 25 0 0 0 0 50 50 40 25 0 0 25 50 75 40 50 25 25 50 75 0 0 50 0 0 0 0 0 0 25 0 0 25 0 0 125 0 0 0 25 0 50 75 0 0 0 0 25 0 0 0 0 0 25 50 0 40 75 0 0 0 0 25 0 0 0 0 25 0 0 0 0 0 0 0 40 0 25 0 0 0 25 0 0 25 0 0 0 0 0 0 0 0 0 0 0 25 0 0 0 0 0 25 40 0 25 0 0 0 0 0 50 0 25 0 0 25 0 25 0 40 0 0 0 50 25 0 0 25 0 25 0 40 25 0 0 0 50 25 0 75 0 0 0 0 40 50 25 0 0 25 75 0 50 0 0 0 0 0 25 0 40 50 0 0 125 50 75 0 25 0 0 25 0 50 0 0 0 0 40 75 100 50 0 25 0 50 0 25 75 0 0 0 0 25 50 0 0 0 25 75 50 150 0 40 0 0 50 25 0 75 25 0 0 135 75 50 0 0 0 25 0 50 75 40 0 0 40 60 45 75 0 100 30 50 115'
          .split(' ')
          .map((m) => (none ? 0 : Number(m))),
      count = mins.map((m) => (m ? Math.max(1, Math.round(m / 24)) : 0));
    days.forEach((d) => {
      mins[d.n] = d.sum;
      count[d.n] = d.rows.length;
    });
    let run = 0,
      best = 0,
      i = 357,
      now = mins[358] || mins[359] ? 1 : 0; // a day dated after today counts as today
    mins.forEach((m) => {
      run = m ? run + 1 : 0;
      best = Math.max(best, run);
    });
    for (; i >= 0 && mins[i]; i--) now++; // today only counts once you've finished something, and doesn't break the streak until it's over
    return { mins, count, best, now };
  }
  all(s) {
    return this.days(s).flatMap((d) => d.rows);
  }
  copyOf(s, what) {
    const r = this.all(s).find((x) => x.what === what && s.log[x.key]);
    return r ? s.log[r.key] : '';
  }
  noteOf(s, what) {
    return s.notes[what] ?? this.copyOf(s, what);
  }
  setNote(v) {
    this.step();
    const s = this.S(),
      notes = { ...s.notes, [s.title]: v },
      last = this.days(s)[0].rows[0] ?? {};
    // during the break you are still writing about the session that just ended
    const log = s.m.startsWith('break') && last.what === (s.title || 'Focus') ? { ...s.log, [last.key]: v } : s.log;
    this.put({ notes, log });
  }
  write(r, v) {
    const s = this.S(),
      newest = this.all(s).find((x) => x.what === r.what).key === r.key,
      same = this.noteOf(s, r.what) === (s.log[r.key] ?? '');
    this.put({ log: { ...s.log, [r.key]: v }, notes: newest && same ? { ...s.notes, [r.what]: v } : s.notes });
  }
  rename(v) {
    this.step();
    const s = this.S(),
      notes = { ...s.notes },
      rows = this.all(s),
      kept = rows.some((r) => r.what === s.title),
      old = rows.find((r) => r.what === v);
    if (!kept && !old && notes[s.title] !== undefined && notes[v] === undefined) {
      notes[v] = notes[s.title];
      delete notes[s.title];
    }
    this.put({ title: v, notes, tag: old && s.names[old.tag] ? old.tag : s.tag });
  }
  look(view, more) {
    const s = { ...this.S(), ...this.shut(this.S()) };
    this.put({
      ...s,
      view,
      row: '',
      back: 0,
      side: false,
      lens: this.tidy(s),
      turned: false,
      turn: s.turn + 1,
      zen: false,
      pop: '',
      menu: false,
      tagPop: false,
      find: '',
      ...more,
    });
    window.scrollTo(0, 0);
  }
  again(r) {
    const s = this.S(),
      has = this.noteOf(s, r.what).trim() !== '';
    this.put({ title: r.what, tag: s.names[r.tag] ? r.tag : '', row: '', view: 'today', pop: '', sheet: false, turned: false });
    window.scrollTo({ top: 0, behavior: this.calm() ? 'auto' : 'smooth' });
    if (has) this.t3 = setTimeout(() => this.put({ sheet: true }), 280);
  }
  // ---- a finished session: rename it, change its tag, or delete it. The time and length stay as they happened
  fixName(r, what) {
    const s = this.S();
    this.put({ fix: { ...s.fix, [r.key]: { ...s.fix[r.key], what: this.cap(what.replace(/\s*\n\s*/g, ' '), 120) } } });
  }
  holdRow(r) {
    this.heldRow = { key: r.key, what: r.what };
  }
  fixDone(r, back) {
    const s = this.S(),
      was = this.heldRow,
      now = this.all(s).find((x) => x.key === r.key);
    this.heldRow = null;
    if (!now || !was || was.key !== r.key) return;
    const what = (back ? '' : now.what.trim()) || was.what,
      notes = { ...s.notes },
      fix = { ...s.fix, [r.key]: { ...s.fix[r.key], what } };
    // the task's living note comes along if no other session has the old name
    if (
      what !== was.what &&
      notes[was.what] !== undefined &&
      notes[what] === undefined &&
      s.title !== was.what &&
      !this.all({ ...s, fix }).some((x) => x.what === was.what)
    ) {
      notes[what] = notes[was.what];
      delete notes[was.what];
    }
    this.put({ fix, notes });
  }
  retag(key, id, rest) {
    const s = this.S(),
      was = this.all(s).find((x) => x.key === key).tag,
      leaves = s.view === 'tag:' + was && id !== was,
      names = rest.names ?? s.names;
    this.put({ ...rest, fix: { ...s.fix, [key]: { ...s.fix[key], tag: id } }, tagPop: false, find: '', row: leaves ? '' : s.row });
    if (leaves)
      this.say(id ? 'Moved to ' + names[id] + '.' : 'Tag removed.', (n) => ({ fix: { ...n.fix, [key]: { ...n.fix[key], tag: was } } }));
  }
  dropRow(r) {
    const s = this.S(),
      gone = s.gone.concat(r.key),
      kept = s.title === r.what || this.all({ ...s, gone }).some((x) => x.what === r.what),
      living = this.noteOf(s, r.what),
      notes = { ...s.notes };
    // the task's living note goes with its last session
    if (kept && living) notes[r.what] = living;
    else if (!kept) delete notes[r.what];
    this.put({ gone, notes, row: '', tagPop: false });
    this.say('Deleted ' + r.what + '.', (n) => ({
      gone: n.gone.filter((k) => k !== r.key),
      notes: !kept && living && n.notes[r.what] === undefined ? { ...n.notes, [r.what]: living } : n.notes,
    }));
  }
  // ---- when sessions can't be loaded, the timer still works and this tries again
  tryAgain() {
    this.put({ trying: true });
    if (this.S().word) {
      this.t7 = setTimeout(() => this.put({ trying: false, word: '' }), 1100);
      return;
    }
    this.t7 = setTimeout(() => {
      const { names, order, log } = { ...this.seedAs('Usual') },
        s = this.S();
      this.put({
        trying: false,
        day: 'usual',
        word: '',
        names: { ...names, ...s.names },
        order: order.concat(s.order),
        log: { ...log, ...s.log },
        turn: s.turn + 1,
      });
    }, 1100);
  }
  // the tab with the timer is out of date: reload it, or, once something here needs saving, take the timer to a new tab (shown in place of this one)
  freshen() {
    const usual = { day: 'usual', stale: '', trying: false };
    if (this.S().stale === 'step') return this.put({ ...usual, gate: 'other', view: 'today', turn: this.S().turn + 1 });
    this.put({ trying: true });
    this.t7 = setTimeout(() => this.put({ ...usual, turn: this.S().turn + 1 }), 700);
  }
  seedAs(day, more) {
    const p = this.props;
    try {
      this.props = { ...p, day, ...more };
      return this.seed();
    } finally {
      this.props = p;
    }
  }
  // ---- narrow windows: the sidebar slides over the page
  openSide() {
    this.put({ side: true, pop: '', tagPop: false, menu: false });
    setTimeout(() => {
      const b = this.root && (this.root.querySelector('.side [aria-pressed=true]') || this.root.querySelector('.side button'));
      if (b) b.focus({ preventScroll: true });
    }, 60);
  }
  shutSide() {
    if (!this.S().side) return;
    this.put({ side: false, adding: false, draft: '' });
    setTimeout(() => {
      const b = this.root && this.root.querySelector('.menu button');
      if (b) b.focus({ preventScroll: true });
    }, 30);
  }
  // Esc closes whatever is on top, one thing at a time
  escape(e) {
    const s = this.S(),
      t = e.target,
      field = /^(INPUT|TEXTAREA)$/.test((t && t.tagName) || '');
    if (s.pop || s.tagPop || s.menu) this.put({ pop: '', tagPop: false, menu: false, find: '' });
    // in the presets: first a number or name goes back to what it was, then one preset back to all of them, then the list closes
    else if (s.tray && s.typing && this.wasNum) this.wasNum();
    else if (s.tray && this.heldLen && this.heldLen.name !== (s.lens.find((x) => x.id === s.edit) ?? this.heldLen).name)
      this.tune(s.edit, { name: this.heldLen.name });
    else if (s.tray && s.edit) this.shutEdit();
    else if (s.tray) this.toggleTray();
    else if (field) t.blur();
    else if (s.side) this.shutSide();
    else if (s.row) this.put({ row: '' });
    else if (s.quit) this.put({ quit: false, quitText: '' });
    else if (s.pNote || s.pTray) this.put({ pNote: false, pTray: false });
    else if (s.sheet) this.put({ sheet: false });
    else if (s.zen) this.toggleZen();
    else return;
    e.preventDefault();
  }
  // names stop at their limit: 24 characters for tags and presets, 120 for tasks, 5,000 for notes
  cap(v, n) {
    const a = [...v];
    return a.length > n ? a.slice(0, n).join('') : v;
  }
  // ---- tags: add, rename and delete where they are
  withTag(s, text) {
    const name = text.trim(),
      had = s.order.find((id) => s.names[id].toLowerCase() === name.toLowerCase());
    if (!name) return null;
    if (had) return { id: had, quiet: s.quiet.filter((x) => x !== had) };
    if (s.order.length >= 30) return null;
    this.n = (this.n || 0) + 1;
    const id = 'new' + this.n;
    return { id, names: { ...s.names, [id]: name }, order: s.order.concat(id), toast: null };
  }
  startAdding() {
    this.put({ adding: true, draft: '', menu: false });
    setTimeout(() => this.draftBox && this.draftBox.focus(), 40);
  }
  endAdding(open) {
    const s = this.S();
    if (!s.adding) return;
    const t = this.withTag(s, s.draft);
    if (!t) return this.put({ adding: false, draft: '' });
    const { id, ...rest } = t;
    if (open) return this.look('tag:' + id, { ...rest, adding: false, draft: '' });
    this.put({ ...rest, adding: false, draft: '' });
  }
  pickTag(id, rest) {
    const s = this.S(),
      more = { quiet: s.quiet.filter((x) => x !== id), ...rest };
    if (typeof s.tagPop === 'string') this.retag(s.tagPop, id, more);
    else this.put({ ...more, tag: id, tagPop: false, find: '' });
  }
  openTagPop(key = true) {
    this.put({ tagPop: key, find: '', pop: '', ...this.shut(this.S()) });
    setTimeout(() => this.findBox && this.findBox.focus({ preventScroll: true }), 40);
  }
  dropTag(id) {
    const s = this.S(),
      names = { ...s.names },
      name = names[id],
      at = s.order.indexOf(id),
      was = { tag: s.tag, quiet: s.quiet.includes(id), view: s.view };
    delete names[id];
    this.look('today', {
      names,
      order: s.order.filter((x) => x !== id),
      quiet: s.quiet.filter((x) => x !== id),
      tag: s.tag === id ? '' : s.tag,
    });
    this.say('Deleted ' + name + '. Its sessions stay in History.', (n) => {
      const order = n.order.slice();
      order.splice(at, 0, id);
      return {
        names: { ...n.names, [id]: name },
        order,
        quiet: was.quiet ? n.quiet.concat(id) : n.quiet,
        tag: was.tag === id && !n.tag ? id : n.tag,
        view: was.view,
        row: '',
      };
    });
  }
  say(text, back, short) {
    clearTimeout(this.t4);
    this.put({ toast: { text, back, short } });
    this.t4 = setTimeout(() => this.put({ toast: null }), 7000);
  }
  // each delete hands over a function that puts back just that one thing, so later changes survive an undo
  undo() {
    const s = this.S();
    clearTimeout(this.t4);
    if (s.toast && s.toast.back) this.put({ ...s.toast.back(s), toast: null, turn: s.turn + 1 });
  }
  // ---- settings: every change counts at once, there is no save button
  tune(id, patch) {
    this.step();
    const s = this.S(),
      lens = s.lens.map((x) => (x.id === id ? { ...x, ...patch } : x));
    this.put({
      lens,
      ...(s.preset === id
        ? this.fit(
            s,
            lens.find((x) => x.id === id),
          )
        : {}),
    });
  }
  // what the timer has to change when it follows preset x
  fit(s, x) {
    const brk = s.m.startsWith('break');
    return { done: Math.min(s.done, brk ? x.n : x.n - 1), ...(s.m === 'ready' && !s.once ? { len: x.f * 60, left: x.f * 60 } : {}) };
  }
  use(id, more) {
    this.step();
    const s = { ...this.S(), once: 0 };
    this.put({
      once: 0,
      preset: id,
      pop: '',
      lens: this.tidy({ ...s, preset: id }, id),
      ...this.fit(
        s,
        s.lens.find((x) => x.id === id),
      ),
      ...more,
    });
  }
  round(x) {
    return x.n * x.f + (x.n - 1) * x.b + x.l;
  }
  blank(x) {
    return x.id.startsWith('new') && !x.name.trim() && x.f === 25 && x.b === 5 && x.l === 15 && x.n === 4;
  }
  // a new preset you never touched goes away by itself
  tidy(s, keep) {
    return s.lens.filter((x) => x.id === keep || x.id === s.preset || !this.blank(x));
  }
  addPreset() {
    const s = { ...this.S(), toast: null },
      had = s.lens.find((x) => this.blank(x));
    if (!had && s.lens.length >= 12) return;
    this.put({ toast: null });
    this.k = (this.k || 0) + 1;
    const id = had ? had.id : 'new' + this.k,
      lens = had ? s.lens : s.lens.concat({ id, name: '', ghost: this.ghost(s), f: 25, b: 5, l: 15, n: 4 });
    if (s.zen || s.view !== 'today') this.look('today', { lens });
    this.put({ lens, tray: true, before: had ? s.before : s.preset });
    this.use(id);
    this.put({ edit: id });
    setTimeout(() => {
      const all = this.root ? this.root.querySelectorAll('.plist .pname') : [],
        i = all[all.length - 1];
      if (i) i.focus({ preventScroll: true });
    }, 60);
  }
  // leaving a preset's name: an emptied one goes back, and so does one that's taken
  settle(id) {
    const s = this.S(),
      x = s.lens.find((y) => y.id === id),
      was = this.heldLen;
    this.heldLen = null;
    if (!x || !was || was.id !== id) return;
    const text = x.name.trim(),
      twin = text && s.lens.find((y) => y !== x && (y.name || y.ghost || 'New preset').toLowerCase() === text.toLowerCase());
    this.tune(id, { name: twin || !text ? was.name : text });
    if (twin) this.say('You already have a preset called ' + (twin.name || twin.ghost || 'New preset') + '.');
  }
  // what a preset with no name yet is called: New preset, then New preset 2
  ghost(s) {
    for (let n = 1; ; n++) {
      const t = 'New preset' + (n > 1 ? ' ' + n : '');
      if (!s.lens.some((x) => (x.name || x.ghost) === t)) return t;
    }
  }
  dropPreset(id) {
    const s = this.S(),
      at = s.lens.findIndex((x) => x.id === id),
      was = s.lens[at],
      lens = s.lens.filter((x) => x.id !== id),
      used = s.preset === id,
      done = s.done,
      ran = s.xs.length;
    this.put({ lens, row: '', ...(used ? { preset: lens[0].id, ...this.fit(s, lens[0]) } : {}) });
    this.say('Deleted ' + (was.name || was.ghost || 'New preset') + '.', (n) => {
      const back = n.lens.slice();
      back.splice(at, 0, was);
      return {
        lens: back,
        ...(used && n.m === 'ready'
          ? { preset: id, once: 0, ...this.fit({ ...n, once: 0, done: n.xs.length === ran ? done : n.done }, was) }
          : {}),
      };
    });
  }
  // ---- drag a preset's name to move it; the others slide out of its way
  tabs() {
    return this.root ? [...this.root.querySelectorAll('.plist .lrow[data-id]')] : [];
  }
  spotsOf() {
    const at = {};
    this.tabs().forEach((e) => {
      const r = e.getBoundingClientRect();
      at[e.dataset.id] = { x: r.left, y: r.top };
    });
    return at;
  }
  move(id, to) {
    const s = this.S(),
      lens = s.lens.slice(),
      from = lens.findIndex((x) => x.id === id);
    if (to < 0 || to >= lens.length || to === from) return false;
    lens.splice(to, 0, lens.splice(from, 1)[0]);
    this.put({ lens });
    return true;
  }
  slide(was, skip) {
    if (this.calm()) return;
    this.tabs().forEach((e) => {
      const a = was[e.dataset.id];
      if (!a || e.dataset.id === skip || !e.animate) return;
      const r = e.getBoundingClientRect();
      if (Math.abs(a.x - r.left) + Math.abs(a.y - r.top) > 1)
        e.animate([{ transform: 'translate(' + (a.x - r.left) + 'px,' + (a.y - r.top) + 'px)' }, { transform: 'none' }], {
          duration: 240,
          easing: 'cubic-bezier(.3,.75,.2,1)',
        });
    });
  }
  hold(e, id) {
    if (e.button || e.pointerType === 'touch' || this.S().lens.length < 2) return;
    const y0 = e.clientY,
      x0 = e.clientX,
      grip = y0 - e.currentTarget.getBoundingClientRect().top,
      box = e.currentTarget.closest('.lbox');
    let on = false,
      py = y0,
      roll = 0;
    const mine = () => this.tabs().find((x) => x.dataset.id === id);
    // the row stays inside the list and follows the pointer up and down only
    const follow = () => {
      this.tabs().forEach((x) => {
        if (x.dataset.id !== id && x.classList.contains('held')) {
          x.classList.remove('held');
          x.style.transform = '';
        }
      });
      const m = mine();
      if (!m) return;
      m.classList.add('held');
      m.style.transform = '';
      const r = m.getBoundingClientRect(),
        b = box.getBoundingClientRect();
      m.style.transform = 'translateY(' + (Math.min(b.bottom - r.height, Math.max(b.top, py - grip)) - r.top) + 'px)';
    };
    const land = () => {
      const m = mine();
      if (!m) return;
      const h = m.getBoundingClientRect(),
        mid = h.top + h.height / 2,
        over = this.tabs().find((x) => {
          if (x === m) return false;
          const r = x.getBoundingClientRect();
          return mid > r.top && mid < r.bottom;
        });
      if (!over) return;
      const to = this.S().lens.findIndex((x) => x.id === over.dataset.id),
        was = this.spotsOf();
      if (this.move(id, to))
        requestAnimationFrame(() => {
          follow();
          this.slide(was, id);
        });
    };
    const go = (ev) => {
      py = ev.clientY;
      if (!on) {
        if (Math.hypot(ev.clientX - x0, py - y0) < 5) return;
        on = true;
        this.root.classList.add('sorting');
        // near an edge of a long list it scrolls
        roll = setInterval(() => {
          const b = box.getBoundingClientRect(),
            d = py < b.top + 20 ? -5 : py > b.bottom - 20 ? 5 : 0,
            was = box.scrollTop;
          if (!d) return;
          box.scrollTop += d;
          if (box.scrollTop !== was) {
            follow();
            land();
          }
        }, 16);
      }
      ev.preventDefault();
      follow();
      land();
    };
    const up = () => {
      document.removeEventListener('pointermove', go);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      clearInterval(roll);
      if (!on) return;
      this.root.classList.remove('sorting');
      const m = mine(),
        from = m && m.style.transform;
      if (m) {
        m.classList.remove('held');
        m.style.transform = '';
        if (m.animate && !this.calm())
          m.animate([{ transform: from }, { transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.3,.75,.2,1)' });
      }
      const stop = (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
      };
      document.addEventListener('click', stop, true);
      setTimeout(() => document.removeEventListener('click', stop, true), 0);
      this.toRow(id);
    };
    document.addEventListener('pointermove', go);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  }
  // Alt and an arrow key do the same from the keyboard
  nudge(e, id) {
    const d = e.altKey && { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    const was = this.spotsOf();
    if (this.move(id, this.S().lens.findIndex((x) => x.id === id) + d))
      requestAnimationFrame(() => {
        this.slide(was);
        const m = this.tabs().find((x) => x.dataset.id === id),
          f = m && m.querySelector('.item');
        if (f) {
          f.focus({ preventScroll: true });
          f.scrollIntoView({ block: 'nearest' });
        }
      });
  }
  setTheme(theme) {
    this.put({ theme, swap: true });
    clearTimeout(this.t5);
    this.t5 = setTimeout(() => this.put({ swap: false }), 420);
  }
  ring() {
    try {
      const A = window.AudioContext || window.webkitAudioContext,
        a = (this.audio = this.audio || new A()),
        t = a.currentTime + 0.02;
      a.resume && a.resume();
      [
        [659.3, 0, 0.13],
        [987.8, 0.16, 0.1],
        [1318.5, 0.16, 0.03],
      ].forEach(([f, d, v]) => {
        const o = a.createOscillator(),
          g = a.createGain();
        o.frequency.value = f;
        g.gain.setValueAtTime(0, t + d);
        g.gain.linearRampToValueAtTime(v, t + d + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d + 1.5);
        o.connect(g);
        g.connect(a.destination);
        o.start(t + d);
        o.stop(t + d + 1.6);
      });
    } catch (e) {
      /* no sound here */
    }
  }
  shortcut(e) {
    const s = this.S(),
      tag = e.target && e.target.tagName,
      k = (e.key || '').toLowerCase();
    if (k === 'escape') return this.escape(e);
    if (k === 'z' && (e.ctrlKey || e.metaKey) && !e.shiftKey && s.toast && s.toast.back && !/^(INPUT|TEXTAREA)$/.test(tag || '')) {
      e.preventDefault();
      return this.undo();
    }
    if (s.gate || s.door) return;
    if (
      !s.keys ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      e.repeat ||
      /^(INPUT|TEXTAREA|SELECT)$/.test(tag || '') ||
      (k === ' ' && tag === 'BUTTON')
    )
      return;
    // the pop-out is a window of its own, so keys pressed in it act on it
    if (this.alone() || (e.target && e.target.closest && e.target.closest('.popw'))) {
      const here = { ' ': () => this.go(), s: () => s.m !== 'ready' && this.stop(), n: () => this.popNotes(), e: () => this.popPresets() }[
        k
      ];
      if (here) {
        e.preventDefault();
        here();
      }
      return;
    }
    const today = (fn) => {
      if (this.S().view !== 'today') this.look('today');
      setTimeout(fn, 60);
    };
    const act = {
      ' ': () => this.go(),
      s: () => s.m !== 'ready' && this.stop(),
      d: () => this.toggleZen(),
      n: () => (s.zen || s.view === 'today' ? this.toggleSheet() : today(() => this.S().sheet || this.toggleSheet())),
      t: () =>
        !s.zen &&
        !s.m.startsWith('break') &&
        today(() => (s.tagPop === true && s.day === 'lost' ? this.put({ tagPop: false }) : this.openTagPop())),
      e: () => s.m === 'ready' && (s.zen ? this.put({ pop: 'clock' }) : today(() => this.toggleTray())),
    }[k];
    if (!act) return;
    e.preventDefault();
    act();
  }
  // closing the panel on a new preset you never touched drops it and brings back the one before
  shut(s) {
    const x = this.cur(s),
      old = s.lens.find((y) => y.id === s.before && y !== x);
    if (!s.tray || !this.blank(x) || !old) return { tray: false, edit: '' };
    return { tray: false, edit: '', preset: old.id, lens: s.lens.filter((y) => y !== x), ...this.fit(s, old) };
  }
  // the list opens on the preset in use, so the arrow keys start there. However it closes, focus goes to the main button, so Space starts
  toggleTray() {
    const s = this.S();
    this.put({ ...(s.tray ? this.shut(s) : { tray: true, edit: '' }), pop: '', tagPop: false, find: '' });
    if (s.tray) this.toGo();
    else this.toRow();
  }
  toRow(id) {
    setTimeout(() => {
      const at = id && this.S().lens.some((x) => x.id === id) ? id : this.cur(this.S()).id,
        b = this.root && this.root.querySelector('.plist .lrow[data-id="' + at + '"] .item');
      if (b) {
        b.scrollIntoView({ block: 'nearest' });
        b.focus({ preventScroll: true });
      }
    }, 30);
  }
  toGo() {
    setTimeout(() => {
      const b = this.root && this.root.querySelector('[data-m="go"]');
      if (b) b.focus({ preventScroll: true });
    }, 30);
  }
  // from one preset back to all of them. A new one you never touched goes away here too
  shutEdit() {
    const s = this.S(),
      id = s.edit,
      x = s.lens.find((y) => y.id === id);
    this.put({ ...(x && this.blank(x) ? this.shut(s) : {}), tray: true, edit: '' });
    this.toRow(id);
  }
  listKeys(e) {
    const d = { ArrowDown: 1, ArrowUp: -1, Home: -99, End: 99 }[e.key];
    if (!d || e.altKey || e.ctrlKey || e.metaKey) return;
    const all = [...e.currentTarget.querySelectorAll('.lrow .item, .lnew')],
      at = all.findIndex((x) => x.parentElement.contains(document.activeElement)),
      to = all[Math.min(all.length - 1, Math.max(0, at + d))];
    e.preventDefault();
    e.stopPropagation();
    if (to) {
      to.focus({ preventScroll: true });
      to.scrollIntoView({ block: 'nearest' });
    }
  }
  toggleSheet() {
    const s = this.S();
    clearTimeout(this.t3);
    this.put({ sheet: !s.sheet, pop: '', ...this.shut(s) });
    if (!s.sheet) setTimeout(() => this.box && this.box.focus({ preventScroll: true }), 80);
  }
  toggleRow(r, e) {
    const s = this.S(),
      row = e && e.currentTarget && e.currentTarget.closest('.row'),
      shut = s.row === r.key;
    const was = this.root && this.root.querySelector('.row.open'),
      fold = row && row.querySelector('.roll>div');
    let need = 0;
    if (!shut && fold) {
      need = row.getBoundingClientRect().top + 80 + fold.scrollHeight - innerHeight;
      if (was && was.compareDocumentPosition(row) & 4) need -= was.querySelector('.roll').offsetHeight + 24;
    }
    this.put({ row: shut ? '' : r.key });
    if (need <= 0) return;
    // bring the whole note into view, in step with it opening
    const y = window.scrollY,
      t0 = performance.now(),
      len = this.calm() ? 1 : 400;
    const step = (t) => {
      const k = Math.min(1, Math.max(0, (t - t0) / len));
      window.scrollTo(0, y + need * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  noteKey(e) {
    const t = e.target,
      at = t.selectionStart,
      from = t.value.lastIndexOf('\n', at - 1) + 1,
      line = t.value.slice(from, at);
    if (e.key === ' ' && line === '-') {
      e.preventDefault();
      t.setSelectionRange(from, at);
      return document.execCommand('insertText', false, '• ');
    }
    if (e.key !== 'Enter' || e.shiftKey || !line.startsWith('• ')) return;
    e.preventDefault();
    if (line === '• ') {
      t.setSelectionRange(from, at);
      return document.execCommand('delete');
    }
    document.execCommand('insertText', false, '\n• ');
  }
  spots() {
    const out = {};
    if (!this.root) return out;
    this.root.querySelectorAll('[data-m]').forEach((e) => {
      if (e.closest('.out')) return;
      const k = e.getAttribute('data-m');
      if (k === 'paper') {
        const q = e.querySelector('textarea'),
          r = q.getBoundingClientRect(),
          c = getComputedStyle(q);
        if (e.classList.contains('open'))
          out[k] = { e, x: r.left + parseFloat(c.paddingLeft), y: r.top + parseFloat(c.paddingTop), w: 1, h: 1, ox: 0, oy: 0 };
        return;
      }
      const r = e.getBoundingClientRect(),
        c = getComputedStyle(e),
        px = (v) => parseFloat(v) || 0;
      const l = k === 'clock' ? px(c.paddingLeft) : 0,
        t = k === 'clock' ? px(c.paddingTop) : 0;
      let x = r.left + l,
        w = r.width - 2 * l;
      if (e.tagName === 'INPUT') {
        const g = document.createElement('canvas').getContext('2d'),
          v = e.value || e.placeholder;
        g.font = c.fontWeight + ' ' + c.fontSize + ' ' + c.fontFamily;
        w = Math.min(r.width, g.measureText(v).width + px(c.letterSpacing) * v.length);
        if (c.textAlign === 'center') x += (r.width - w) / 2;
      }
      out[k] = { e, x, y: r.top + t, w, h: r.height - 2 * t, ox: x - r.left, oy: t };
    });
    return out;
  }
  fly(was) {
    const now = this.spots();
    Object.keys(now).forEach((k) => {
      const a = was[k],
        b = now[k];
      if (!a || !a.w || !b.w || !b.e.animate) return;
      const sx = a.w / b.w,
        sy = k === 'go' || k === 'bar' ? a.h / b.h : sx,
        o = { transformOrigin: b.ox + 'px ' + b.oy + 'px' };
      b.e.animate(
        [
          { ...o, transform: 'translate(' + (a.x - b.x) + 'px,' + (a.y - b.y) + 'px) scale(' + sx + ',' + sy + ')' },
          { ...o, transform: 'none' },
        ],
        { duration: 560, easing: 'cubic-bezier(.3,.75,.2,1)' },
      );
    });
  }
  // ---- the pop-out: the same session, with its own notes and presets open or closed
  alone() {
    return this.props.popout === 'Alone';
  }
  popNotes() {
    const s = this.S();
    this.put({ pNote: !s.pNote, pTray: false });
    if (!s.pNote) setTimeout(() => this.popBox && this.popBox.focus({ preventScroll: true }), 80);
  }
  popPresets() {
    const s = this.S();
    if (s.m === 'ready') this.put({ pTray: !s.pTray, pNote: false });
  }
  toggleZen() {
    const zen = !this.S().zen,
      calm = this.calm(),
      was = calm ? {} : this.spots();
    this.moved = Date.now();
    clearTimeout(this.gone);
    this.put({ zen, pop: '', ...this.shut(this.S()), tagPop: false, menu: false, idle: false, turned: true, leaving: zen && !calm });
    if (calm) return;
    requestAnimationFrame(() => this.fly(was));
    if (zen) this.gone = setTimeout(() => this.put({ leaving: false }), 240);
  }
  renderVals() {
    const s = this.S(),
      today = s.view === 'today',
      isAll = s.view === 'history',
      tagId = s.view.startsWith('tag:') ? s.view.slice(4) : '',
      isTag = tagId !== '';
    const days = this.days(s),
      sum = days[0].sum,
      later = days.find((d) => d.n > 358),
      days1 = days
        .slice()
        .sort((a, b) => b.n - a.n)
        .filter((d) => d.back === (isTag ? 0 : s.back))
        .map((d) => {
          const rows = isTag ? d.rows.filter((r) => r.tag === tagId) : d.rows;
          return { name: d.name, rows, sum: rows.reduce((n, r) => n + r.l, 0) };
        })
        .filter((d) => d.rows.length);
    const brk = s.m.startsWith('break'),
      on = s.m === 'focus' || s.m === 'break',
      busy = s.m === 'focus' || s.m === 'paused';
    const L = Math.ceil(s.left),
      note = this.noteOf(s, s.title),
      written = note.trim() !== '';
    const fmt = (m) => (m < 60 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : ''));
    const lines = (v, n) => v.split('\n').reduce((k, l) => k + Math.max(1, Math.ceil(l.length / n)), 0);
    const by = (id) => days[0].rows.filter((r) => r.tag === id).reduce((n, r) => n + r.l, 0);
    const row = (r, i, list) => {
      const n = s.log[r.key] ?? '',
        has = n.trim() !== '',
        open = s.row === r.key;
      return {
        ...r,
        tag: isTag ? '' : (s.names[r.tag] ?? ''),
        cls: 'row' + (open ? ' open' : '') + (s.fresh && days[0].rows[0] && list[0].key === days[0].rows[0].key && i === 0 ? ' in' : ''),
        len: r.l + 'm',
        shown: r.what || ' ',
        shut: !open,
        tagged: !open && !isTag && !!s.names[r.tag],
        words: open || (!isTag && !!s.names[r.tag]) ? 'words wraps' : 'words',
        meta: open || has || (!isTag && !!s.names[r.tag]),
        said: [r.what, s.names[r.tag], r.at, r.l + ' minutes', has ? 'has a note' : ''].filter(Boolean).join(', '),
        hold: () => this.holdRow(r),
        fixName: (e) => this.fixName(r, e.target.value),
        fixDone: () => this.fixDone(r),
        fixKey: (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.target.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            this.fixDone(r, true);
            e.target.blur();
          }
        },
        pill: s.names[r.tag] ?? 'Tag',
        hasPill: !!r.tag && (!!s.names[r.tag] || s.day === 'lost'),
        noPill: !r.tag || (!s.names[r.tag] && s.day !== 'lost'),
        pillPad: s.names[r.tag] || (r.tag && s.day === 'lost') ? '0 10px' : '0 5px',
        pillName: s.names[r.tag] ? 'Tag: ' + s.names[r.tag] + '. Change tag' : 'Add a tag',
        pillTip: s.names[r.tag] ? '' : 'Add a tag',
        pillBg: s.names[r.tag] ? 'var(--soft)' : 'var(--hov)',
        pillInk: s.names[r.tag] ? 'var(--acc)' : 'var(--sub)',
        picking: s.tagPop === r.key,
        pickTag: () => (s.tagPop === r.key ? this.put({ tagPop: false, find: '' }) : this.openTagPop(r.key)),
        drop: () => this.dropRow(r),
        note: n,
        mark: has,
        open,
        rows: Math.max(1, lines(n, 70)),
        can: r.what !== s.title && !busy,
        again: () => this.again(r),
        toggle: (e) => this.toggleRow(r, e),
        write: (e) => this.write(r, this.cap(e.target.value, 5000)),
      };
    };
    const clock = String(Math.floor(L / 60)).padStart(2, '0') + ':' + String(L % 60).padStart(2, '0');
    const pick = (yes) => (yes ? { bg: 'var(--hov)', w: 600 } : { bg: 'transparent', w: 400 }),
      tip = (t, k) => (s.keys ? t + ' (' + k + ')' : t);
    // minutes per day, by tag. The base is everything before the days listed one by one
    const none = s.day === 'first' || s.day === 'lost',
      perTag = (d) => {
        const o = {};
        d.rows.forEach((r) => {
          o[r.tag] = (o[r.tag] ?? 0) + r.l;
        });
        return o;
      };
    const past = [
        ['Tue', none ? {} : { w: 30, a: 15 }],
        ['Wed', none ? {} : { w: 50, r: 25 }],
        ['Thu', {}],
      ].concat([355, 356, 357].map((n, i) => [['Fri', 'Sat', 'Sun'][i], perTag(days.find((d) => d.n === n) ?? { rows: [] })])),
      base = none ? {} : { w: 3025, r: 1275, a: 665 };
    const tot = (o) => Object.values(o).reduce((n, v) => n + v, 0),
      wk = past.map(([d, o]) => [d, isTag ? (o[tagId] ?? 0) : tot(o)]).concat([['Today', isTag ? by(tagId) : sum]]),
      top = Math.max(1, ...wk.map((d) => d[1]));
    const next = later ? perTag(later) : {},
      week = (id) => (past[5][1][id] ?? 0) + by(id) + (next[id] ?? 0),
      hist = this.old().find((x) => x[0] === tagId),
      ever = isTag ? (base[tagId] ?? (hist ? hist[2] : 0)) + days.reduce((n, d) => n + (perTag(d)[tagId] ?? 0), 0) : 0,
      lately = wk.some((d) => d[1] > 0);
    const { mins, count, best, now } = this.record(s, days),
      some = mins.some((m) => m > 0),
      loaded = s.day !== 'lost',
      first = mins.findIndex((m) => m > 0),
      oldest = first >= 0 && first < 182 ? 1 : 0,
      thisWeek = tot(past[5][1]) + sum + tot(next);
    let tagRun = 0;
    if (isTag) {
      tagRun = wk[6][1] || next[tagId] ? 1 : 0;
      for (let i = 5; i >= 0 && wk[i][1]; i--) tagRun++;
    }
    const plural = (n, one) => n + ' ' + one + (n === 1 ? '' : 's');
    const shade = (m) => (m === 0 ? 'var(--hov)' : m <= 30 ? 'var(--l1)' : m <= 60 ? 'var(--l2)' : m <= 120 ? 'var(--l3)' : 'var(--acc)');
    const day0 = Date.UTC(2025, 11, 28),
      dayAt = (n) => new Date(day0 + n * 864e5),
      MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
      MON = MONTHS.map((m) => m.slice(0, 3));
    // the grid shows 26 weeks at a time, and the arrows move it by as much
    const from = s.back ? 0 : 182,
      till = s.back ? 181 : later && later.sum ? 359 : 358,
      half = (back) => {
        const a = dayAt(back ? 6 : 188),
          b = dayAt(back ? 181 : 358),
          ya = a.getUTCFullYear(),
          yb = b.getUTCFullYear();
        return MONTHS[a.getUTCMonth()] + (ya === yb ? '' : ' ' + ya) + ' to ' + MONTHS[b.getUTCMonth()] + ' ' + yb;
      };
    const side = (id) => ({
      name: s.names[id],
      time: loaded && by(id) ? fmt(by(id)) : '',
      week: week(id) ? fmt(week(id)) : '',
      on: tagId === id,
      bg: pick(tagId === id).bg,
      w: pick(tagId === id).w,
      open: () => this.look('tag:' + id),
    });
    const shown = s.order.filter((id) => !s.quiet.includes(id)),
      q = s.find.trim(),
      starts = (id) => (s.names[id].toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1),
      hits = (q ? s.order : shown)
        .filter((id) => s.names[id].toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => (q ? starts(a) - starts(b) || s.names[a].localeCompare(s.names[b]) : 0));
    const held = typeof s.tagPop === 'string' ? (this.all(s).find((r) => r.key === s.tagPop) ?? {}).tag : s.tag,
      picks = hits.map((id) => ({ name: s.names[id], ink: 'var(--ink)', old: true, on: id === held, pick: () => this.pickTag(id) }));
    if (q && s.order.length < 30 && !s.order.some((id) => s.names[id].toLowerCase() === q.toLowerCase()))
      picks.push({
        name: 'Add "' + q + '"',
        ink: 'var(--acc)',
        fresh: true,
        pick: () => {
          const { id, ...rest } = this.withTag(this.S(), q);
          this.pickTag(id, rest);
        },
      });
    if (q && s.order.length >= 30 && !hits.length) picks.push({ name: 'You can have up to 30 tags.', ink: 'var(--sub)', pick: () => {} });
    if (!q && s.names[held]) picks.push({ name: 'No tag', ink: 'var(--sub)', old: true, pick: () => this.pickTag('') });
    const c = this.cur(s),
      up = (v) => (v < 5 ? v + 1 : (Math.floor(v / 5) + 1) * 5),
      down = (v) => (v <= 5 ? v - 1 : (Math.ceil(v / 5) - 1) * 5);
    // a number you can step or type; typing is held to the limits when you leave the field
    const num = (key, v, lo, hi, unit, more, less, set) => {
      const held = s.typing && s.typing.key === key,
        text = held ? s.typing.text : String(v),
        inc = () => set(Math.min(hi, more(v))),
        dec = () => set(Math.max(lo, less(v)));
      return {
        text,
        w: 'calc(' + Math.max(1, text.length) + 'ch + 10px)',
        unit,
        range: lo + ' to ' + hi + (unit ? ' ' + unit : ''),
        min: v <= lo,
        max: v >= hi,
        more: inc,
        less: dec,
        type: (e) => {
          const raw = String(e.target.value).replace(/\D/g, '').slice(0, 3),
            n = parseInt(raw, 10);
          this.put({ typing: { key, text: raw } });
          if (n >= lo && n <= hi) set(n);
        },
        look: () => {
          this.wasNum = () => {
            set(v);
            this.put({ typing: null });
          };
          this.put({ hint: { key, id: key.slice(0, -1), text: lo + ' to ' + hi + (unit ? ' minutes' : ' sessions') } });
        },
        done: () => {
          if (this.S().hint) this.put({ hint: null });
          const t = this.S().typing;
          if (!t || t.key !== key) return;
          const n = parseInt(t.text, 10);
          this.put({ typing: null });
          if (n) set(Math.min(hi, Math.max(lo, n)));
        },
        keys: (e) => {
          if (e.key === 'Enter') return e.target.blur();
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
          e.preventDefault();
          this.put({ typing: null });
          (e.key === 'ArrowUp' ? inc : dec)();
        },
      };
    };
    const once = brk
      ? num('once', Math.round(s.rest / 60), s.big ? 5 : 1, s.big ? 60 : 30, 'min', up, down, (v) =>
          this.put({ rest: v * 60, left: v * 60 }),
        )
      : num('once', Math.round(s.len / 60), 15, 180, 'min', up, down, (v) => this.put({ once: v, len: v * 60, left: v * 60 }));
    const rhythm = (x) =>
      Array.from({ length: x.n * 2 }, (_, i) =>
        i % 2 ? { m: i === x.n * 2 - 1 ? x.l : x.b, h: 4, bg: 'var(--brk)' } : { m: x.f, h: 12, bg: 'var(--acc)' },
      );
    const theme = s.theme || (this.props.theme === 'Dark' ? 'Dark' : 'Light'),
      dark = theme === 'Dark' || (theme === 'Auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    const describe = (x) => x.f + ' min, ' + x.b + ' min break';
    const lengths = s.lens.map((x) => {
      const on = c.id === x.id,
        time = fmt(this.round(x)),
        told = s.hint && s.hint.id === x.id ? s.hint.text : '',
        sum = x.n + ' sessions with breaks take ' + time + '.';
      const f = num(x.id + 'f', x.f, 15, 180, 'min', up, down, (v) => this.tune(x.id, { f: v })),
        b = num(x.id + 'b', x.b, 1, 30, 'min', up, down, (v) => this.tune(x.id, { b: v })),
        l = num(x.id + 'l', x.l, 5, 60, 'min', up, down, (v) => this.tune(x.id, { l: v })),
        n = num(
          x.id + 'n',
          x.n,
          2,
          8,
          '',
          (v) => v + 1,
          (v) => v - 1,
          (v) => this.tune(x.id, { n: v }),
        );
      return {
        ticked: on && !s.once,
        weight: on && !s.once ? 600 : 400,
        short: x.n + ' × ' + x.f + ' min',
        whole: (x.name || x.ghost || 'New preset').length > 17 ? x.name || x.ghost : '',
        brief: told ? told + '.' : time + ' with breaks',
        pickList: () => {
          this.use(x.id);
          this.put({ tray: false, edit: '' });
          this.toGo();
        },
        pickHere: () => {
          this.use(x.id);
          this.put({ pTray: false });
        },
        change: () => {
          this.put({ edit: x.id });
          setTimeout(() => {
            const b = this.root && this.root.querySelector('.plist .ico');
            if (b) b.focus({ preventScroll: true });
          }, 30);
        },
        changeAway: () => this.look('today', { tray: true, edit: x.id }),
        id: x.id,
        hold: (e) => this.hold(e, x.id),
        nudge: (e) => this.nudge(e, x.id),
        name: x.name,
        label: x.name || x.ghost || 'New preset',
        on,
        off: !on,
        rename: (e) => this.tune(x.id, { name: this.cap(e.target.value, 24) }),
        holdName: () => {
          this.heldLen = { id: x.id, name: x.name };
        },
        settle: () => this.settle(x.id),
        spare: s.lens.length > 1,
        drop: () => this.dropPreset(x.id),
        pick: () => this.use(x.id),
        f,
        b,
        l,
        n,
        nameKey: (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.target.blur();
          }
        },
        rhythm: rhythm(x),
        say: told ? told + '.' : sum,
      };
    });
    const listed = s.zen && !brk; // the bare timer has no panel, so its menu lists the presets
    const alone = this.alone(),
      size = /^(\d+)x(\d+)$/.exec(this.props.popSize ?? ''),
      papered = s.pNote || s.pTray;
    const tagged = !!(s.names[s.tag] || (s.tag && !loaded));
    const face = () => {
      const f = s.gate ? 1 : Math.max(0, Math.min(1, s.left / (brk ? s.rest : s.len))),
        r = 3.75,
        a = (1 - f) * 2 * Math.PI,
        at = (9 + r * Math.sin(a)).toFixed(2) + ' ' + (10.4 - r * Math.cos(a)).toFixed(2);
      return f > 0.999
        ? 'M9 6.65a3.75 3.75 0 1 1 0 7.5a3.75 3.75 0 1 1 0-7.5z'
        : f < 0.004
          ? 'M9 10.4z'
          : 'M9 10.4L' + at + 'A' + r + ' ' + r + ' 0 ' + (f > 0.5 ? 1 : 0) + ' 1 9 6.65z';
    };
    return {
      dialInk: brk && !s.gate ? 'var(--brk)' : 'var(--sun)',
      dialFace: face(),
      showApp: !alone && !s.door,
      popOn: s.popped,
      popOut: () => alone || this.put({ popped: !s.popped, pNote: false, pTray: false }),
      popTip: s.popped ? 'Close the pop-out' : 'Pop out',
      popBg: s.popped ? 'var(--hov)' : 'transparent',
      popClass: 'popw' + (alone ? '' : ' floats') + (size ? ' wide' : ''),
      pBodyClass: 'pbody' + (size ? ' sized' : '') + (papered ? '' : ' bare'),
      pBox: size ? 'width: ' + size[1] + 'px; height: ' + size[2] + 'px' : '',
      pDot: c.n > 5 ? 10 : 14,
      pDotsClass: c.n > 5 ? 'pdots many' : 'pdots',
      pUndo: !!(s.toast && s.toast.short),
      pSteady: !(s.toast && s.toast.short),
      pNote: s.pNote,
      pNotes: () => this.popNotes(),
      pNotesTip: tip('Notes', 'N'),
      pNotesBg: s.pNote ? 'var(--hov)' : 'transparent',
      pNoteClass: s.pNote ? 'open' : '',
      pNoteRef: (el) => {
        if (el) this.popBox = el;
      },
      pNoteRows: Math.max(4, lines(note, 48)),
      pTray: s.pTray,
      pPresets: () => this.popPresets(),
      pTrayClass: s.pTray ? 'open' : '',
      pLabelClass: s.m === 'ready' ? 'h plabel' : 'plabel gone',
      rootClass:
        'ws' +
        (alone ? ' alone' : '') +
        (dark ? ' dark' : '') +
        (s.zen ? ' zen' : '') +
        (s.idle && s.zen ? ' idle' : '') +
        (s.swap ? ' swap' : ''),
      rootRef: (el) => {
        this.root = el;
        const page = el && el.querySelector('main');
        if (page) page.inert = s.side && innerWidth < 796;
      },
      listClass: s.snap ? 'snap' : '',
      pageClass: 'page ' + (s.turn % 2 ? 'fadeB' : 'fadeA'),
      zen: s.zen,
      full: !s.zen,
      popTool: !s.zen && !s.stale,
      zenTip: tip(s.zen ? 'Show everything' : 'Distraction-free', 'D'),
      zenName: s.zen ? 'Show everything' : 'Distraction-free',
      soloClass: today ? 'solo' : 'solo soft',
      toggleZen: () => this.toggleZen(),
      wake: () => {
        this.moved = Date.now();
        if (s.idle) this.put({ idle: false });
      },
      showToday: today && (!s.zen || !!s.leaving),
      showHistory: (isAll || isTag) && !s.zen,
      showSettings: s.view === 'settings' && !s.zen,
      colClass: s.zen ? 'out' : s.turned ? 'back' : '',
      onToday: today,
      onHistory: isAll,
      onSettings: s.view === 'settings',
      goToday: () => this.look('today'),
      goHistory: () => this.look('history'),
      goSettings: () => this.look('settings'),
      todayBg: pick(today).bg,
      todayWeight: pick(today).w,
      historyBg: pick(isAll).bg,
      historyWeight: pick(isAll).w,
      settingsBg: pick(s.view === 'settings').bg,
      settingsInk: s.view === 'settings' ? 'var(--ink)' : 'var(--sub)',
      todaySide: !today && s.m !== 'ready' ? clock : sum && loaded ? fmt(sum) : '',
      dim: on && today && !s.gate ? 'off' : '',
      total: fmt(sum),
      hasTotal: sum > 0 && loaded,
      hasFinished: days[0].rows.length > 0,
      // nothing finished yet, or nothing loaded
      hello: loaded && !some,
      morning: loaded && !sum && now > 1,
      ...(() => {
        const g = s.gate,
          w = today || s.word === 'save' || s.word === 'late' ? s.word : '';
        const text = {
          save: "Your sessions aren't being saved right now.",
          late: "Your last session isn't saved yet. Keep this tab open.",
          lost: "Couldn't restore your last timer.",
          ended: 'Your session ended after an hour on pause. 18 minutes are saved.',
        }[w];
        const cant = "Some settings can't be changed ";
        if (s.view === 'settings' && !(s.stale && !g))
          return {
            cantLoad: !loaded,
            notice: s.trying
              ? 'Loading your settings'
              : cant + (g === 'old' ? 'until you reload this tab.' : g === 'wait' ? 'until you close other Wellspent tabs.' : 'right now.'),
            canTry: !s.trying && g !== 'wait',
            tryLabel: g === 'old' ? 'Reload tab' : 'Try again',
            tryAgain: () => (g === 'old' ? this.passGate() : this.tryAgain()),
          };
        if (s.stale && !g)
          return {
            cantLoad: true,
            notice: s.trying
              ? 'Reloading'
              : s.stale === 'step'
                ? "This tab can't save your time. Press Use here in a new one."
                : 'Wellspent was updated. Reload this tab and your timer carries on.',
            canTry: !s.trying,
            tryLabel: s.stale === 'step' ? 'Open a new tab' : 'Reload tab',
            tryAgain: () => this.freshen(),
          };
        if (g === 'old' && !today)
          return {
            cantLoad: isAll || isTag,
            notice: 'Reload this tab to see your sessions.',
            canTry: true,
            tryLabel: 'Reload tab',
            tryAgain: () => this.passGate(),
          };
        if (g === 'wait' && !today)
          return { cantLoad: isAll || isTag, notice: 'Close other Wellspent tabs to see your sessions.', canTry: false };
        return {
          cantLoad: !g && (!loaded || !!w),
          notice: s.trying ? (w ? 'Saving' : 'Loading your sessions') : w ? text : "Your sessions can't be loaded right now.",
          canTry: !s.trying && w !== 'lost' && w !== 'ended',
          tryLabel: 'Try again',
          tryAgain: () => this.tryAgain(),
        };
      })(),
      gated: !!s.gate,
      hasTimer: !s.gate,
      timerTools: !s.gate,
      gateTitle:
        {
          other: 'Wellspent is open in another tab',
          stuck: "The other tab isn't answering",
          old: 'Wellspent was updated in another tab',
          wait: 'Close other Wellspent tabs to finish updating',
        }[s.gate] ?? '',
      gateText:
        {
          other: 'The timer is in that tab.',
          stuck: 'Close it to use the timer here.',
          old: 'Reload this tab to use the timer here.',
          wait: "This one carries on by itself once they're closed.",
        }[s.gate] ?? '',
      gateDoes: s.gate === 'other' || s.gate === 'old',
      gateButton: s.gate === 'old' ? 'Reload tab' : s.moving ? 'Moving it here' : 'Use here',
      passGate: () => s.moving || this.passGate(),
      showMissing: s.view === 'missing' && !s.zen,
      showPrivacy: s.view === 'privacy' && !s.zen && !s.door,
      // accounts
      showDoor: !!s.door,
      doorPrivacy: s.view === 'privacy',
      welcome: s.door === 'welcome' && s.view !== 'privacy',
      enter: () => this.enter(),
      backOut: () => this.put({ view: 'today' }),
      goPrivacy: () => (s.door ? this.put({ view: 'privacy' }) : this.look('privacy')),
      doorFoot: s.view !== 'privacy',
      ...(() => {
        const d = s.view === 'privacy' ? '' : s.door,
          out = () => this.leave();
        const say = {
          ask: [
            "Add this device's 412 sessions to your account?",
            'They were saved here before you signed in.',
            'Add to my account',
            'Delete from this device',
            () => this.addAll(),
            () => this.put({ door: 'sure' }),
          ],
          sure: [
            'Delete these 412 sessions for good?',
            "There's no other copy.",
            'Keep them',
            'Delete',
            () => this.put({ door: 'ask' }),
            () => this.home(),
          ],
          adding: ['Adding your sessions', s.added + ' of 412'],
          wake: ['Waking up the server', 'This can take a minute if nobody has been here for a while.'],
          full: [
            'Wellspent is full right now',
            'The beta has room for 100 people, and every spot is taken. Your account is ready, so sign in again another day.',
            '',
            'Sign out',
            null,
            out,
          ],
        }[d];
        return {
          doorCard: !!say,
          doorTitle: say ? say[0] : '',
          doorText: say ? say[1] : '',
          doorDoes: !!(say && say[3]),
          doorMain: say && say[2] ? say[2] : '',
          doorOther: say ? say[3] : '',
          doorGo: say ? say[4] : null,
          doorNo: say ? say[5] : null,
          doorBar: d === 'adding' || d === 'wake',
          doorBarClass: d === 'wake' ? 'wait on' : 'wait',
          doorPct: d === 'wake' ? 30 : Math.round((s.added / 412) * 100),
        };
      })(),
      signed: s.signed,
      unsigned: !s.signed,
      signOut: () => this.leave(),
      quitting: s.quit,
      quitClass: s.quit ? 'leave open' : 'leave',
      quitLabel: s.quit ? 'Never mind' : 'Delete',
      quitText: s.quitText,
      quitOff: s.quitText.trim().toLowerCase() !== 'delete',
      typeQuit: (e) => this.put({ quitText: e.target.value }),
      quitRef: (el) => {
        this.quitBox = el;
      },
      quitKey: (e) => {
        if (e.key === 'Enter' && s.quitText.trim().toLowerCase() === 'delete') this.leave('Your account and everything in it are deleted.');
      },
      toggleQuit: () => {
        this.put({ quit: !s.quit, quitText: '' });
        if (!s.quit) setTimeout(() => this.quitBox && this.quitBox.focus({ preventScroll: true }), 80);
      },
      quit: () => this.leave('Your account and everything in it are deleted.'),
      loaded,
      someEver: isAll && loaded && some,
      noneEver: isAll && loaded && !some,
      weekTotal: thisWeek ? fmt(thisWeek) : 'Nothing yet',
      hasStreak: now > 1,
      noStreak: now < 2,
      streakText: plural(now, 'day'),
      longest: plural(best, 'day'),
      yearTotal: fmt(tot(mins.slice(4))),
      yearCount: plural(tot(count.slice(4)), 'session'),
      // looking back, half a year at a time
      spanName: half(s.back),
      hasArrows: oldest > 0,
      atStart: s.back >= oldest,
      atEnd: s.back === 0,
      prevTip: s.back >= oldest ? 'No earlier sessions' : half(s.back + 1),
      nextTip: s.back === 0 ? 'This is the latest' : half(s.back - 1),
      spanClass: s.back ? 'fadeB' : 'fadeA',
      stepBack: () => {
        const n = this.S().back;
        if (n < oldest) this.put({ back: n + 1, row: '', tagPop: false });
      },
      stepOn: () => {
        const n = this.S().back;
        if (n) this.put({ back: n - 1, row: '', tagPop: false });
      },
      // the sidebar in a narrow window
      side: s.side,
      sideShown: s.side ? 'shown' : '',
      veilClass: s.side ? 'veil shown' : 'veil',
      openSide: () => this.openSide(),
      shutSide: () => this.shutSide(),
      awayClock: !today && s.m !== 'ready',
      // tags in the sidebar
      canTag: loaded && s.order.length < 30,
      canAdd: s.lens.length < 12,
      tags: shown.map(side),
      moreTags: s.quiet.map(side),
      hasMore: s.quiet.length > 0,
      more: s.more,
      moreClass: s.more ? 'open' : '',
      moreLabel: s.more ? 'Show fewer' : 'Show ' + s.quiet.length + ' more',
      toggleMore: () => this.put({ more: !s.more }),
      adding: s.adding,
      draft: s.draft,
      draftRef: (el) => {
        this.draftBox = el;
      },
      setDraft: (e) => this.put({ draft: this.cap(e.target.value, 24) }),
      startAdding: () => this.startAdding(),
      draftDone: () => this.endAdding(false),
      draftKey: (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          this.endAdding(true);
        }
      },
      // a tag's own page
      isAll,
      isTag,
      tagName: s.names[tagId] ?? '',
      tagWeek: week(tagId) ? fmt(week(tagId)) : 'Nothing yet',
      tagAll: fmt(ever),
      tagLast: hist ? hist[3] : '',
      tagUsed: isTag && lately && tagRun < 2,
      tagGoing: isTag && lately && tagRun > 1,
      tagRun: plural(tagRun, 'day'),
      tagQuiet: isTag && !lately && ever > 0,
      tagEmpty: isTag && ever === 0,
      showWeek: loaded && (isAll ? some : lately),
      canStart: !busy && loaded && !s.gate,
      retitle: (e) => loaded && this.put({ names: { ...s.names, [tagId]: this.cap(e.target.value, 24) } }),
      nameRef: (el) => {
        this.nameBox = el;
      },
      holdName: () => {
        this.held = s.names[tagId];
      },
      settleName: () => {
        const n = this.S().names,
          text = (n[tagId] ?? '').trim(),
          twin = this.S().order.find((id) => id !== tagId && n[id].toLowerCase() === text.toLowerCase());
        if (n[tagId] === undefined) return;
        this.put({ names: { ...n, [tagId]: !text || twin ? this.held || 'Untitled' : text } });
        if (twin) this.say('You already have a tag called ' + n[twin] + '.');
      },
      nameKey: (e) => {
        if (e.key === 'Enter') e.target.blur();
      },
      menu: s.menu,
      toggleMenu: () => this.put({ menu: !s.menu }),
      focusName: () => {
        this.put({ menu: false });
        setTimeout(() => {
          if (this.nameBox) {
            this.nameBox.focus();
            this.nameBox.select();
          }
        }, 30);
      },
      dropTag: () => this.dropTag(tagId),
      startTag: () => {
        this.look('today', { tag: tagId, title: '', sheet: false, quiet: s.quiet.filter((x) => x !== tagId) });
        setTimeout(() => {
          const i = this.root && this.root.querySelector('.now input');
          if (i) i.focus({ preventScroll: true });
        }, 60);
      },
      // the tag on the card
      pill: s.names[s.tag] ?? (s.tag && !loaded ? 'Tag' : 'Add a tag'),
      pillBg: s.names[s.tag] || (s.tag && !loaded) ? 'var(--soft)' : 'var(--hov)',
      pillInk: s.names[s.tag] || (s.tag && !loaded) ? 'var(--acc)' : 'var(--sub)',
      tagsWide: loaded ? '252px' : 'max-content',
      tagsFixed: !loaded,
      tagsOpen: loaded,
      hasPill: tagged,
      noPill: !tagged,
      pillPad: tagged ? '0 12px' : '0 6px',
      pillName: tagged ? 'Tag: ' + (s.names[s.tag] ?? 'Tag') + '. Change tag' : 'Add a tag',
      tagTip: tagged ? '' : tip('Add a tag', 'T'),
      tagPop: s.tagPop === true,
      cardPicking: s.tagPop === true,
      toggleTagPop: () => (s.tagPop === true ? this.put({ tagPop: false, find: '' }) : this.openTagPop()),
      find: s.find,
      findRef: (el) => {
        this.findBox = el;
      },
      setFind: (e) => this.put({ find: this.cap(e.target.value, 24) }),
      findKey: (e) => {
        if (e.key === 'Enter' && picks[0]) {
          e.preventDefault();
          picks[0].pick();
        }
      },
      picks,
      toast: !!s.toast && !alone,
      toastText: s.toast ? s.toast.text : '',
      canUndo: !!(s.toast && s.toast.back),
      undo: () => this.undo(),
      title: s.title,
      setTitle: (e) => this.rename(this.cap(e.target.value, 120)),
      focusSide: !brk,
      breakSide: brk,
      breakName: s.big ? 'Long break' : 'Short break',
      upNext: 'Up next: ' + (s.title || 'session ' + ((s.done % c.n) + 1)),
      note,
      noteRows: Math.max(3, lines(note, 74)),
      setNote: (e) => this.setNote(this.cap(e.target.value, 5000)),
      noteKey: (e) => this.noteKey(e),
      noteRef: (el) => {
        if (el) this.box = el;
      },
      sheet: s.sheet,
      sheetClass: s.sheet ? 'sheet open' : written ? 'sheet peek' : 'sheet',
      slipClass: s.sheet ? 'slip open' : 'slip',
      notesInk: written ? 'var(--acc)' : 'var(--sub)',
      notesBg: s.sheet ? 'var(--hov)' : 'transparent',
      notesTip: tip('Notes', 'N'),
      notesName: written ? 'Notes, has a note' : 'Notes',
      toggleSheet: () => this.toggleSheet(),
      clock,
      clockInk: brk ? 'var(--brk)' : 'var(--ink)',
      locked: s.m !== 'ready',
      clockShut: s.m !== 'ready' && s.m !== 'breakReady',
      clockLabel:
        s.m === 'ready' ? 'Change the length, just this once' : s.m === 'breakReady' ? 'Change the break, just this once' : 'Time left',
      pct: Math.round((1 - s.left / (brk ? s.rest : s.len)) * 1000) / 10,
      tone: brk ? 'var(--brk)' : 'var(--acc)',
      track: brk ? 'var(--bsoft)' : 'var(--soft)',
      dots: Array.from({ length: c.n }, (_, i) =>
        i < s.done
          ? { fill: 'var(--acc)', stroke: 'var(--acc)', tick: 'var(--card)' }
          : { fill: 'transparent', stroke: i === s.done && !brk ? 'var(--acc)' : 'var(--ring)', tick: 'transparent' },
      ),
      sessionLabel: brk ? s.done + ' of ' + c.n + ' done' : 'Session ' + Math.min(s.done + 1, c.n) + ' of ' + c.n,
      showStop: s.m !== 'ready',
      stopLabel: brk ? 'Skip break' : 'Stop',
      stopTip: tip(brk ? 'Skip break' : 'Stop', 'S'),
      stop: () => this.stop(),
      go: () => this.go(),
      goLabel: { ready: 'Start focus', focus: 'Pause', paused: 'Resume', breakReady: 'Start break', break: 'Pause', breakPaused: 'Resume' }[
        s.m
      ],
      popClock: s.pop === 'clock',
      togglePop: () => {
        this.put({ pop: s.pop === 'clock' ? '' : 'clock', tagPop: false });
        if (s.pop !== 'clock' && !s.zen)
          setTimeout(() => {
            if (this.onceBox) this.onceBox.focus({ preventScroll: true });
          }, 40);
      },
      listInPop: listed,
      onceMargin: listed ? '6px 0' : '0',
      oncePad: listed ? '40px' : '12px',
      onceBorder: listed ? '1px 0' : '0',
      presetName: s.once ? 'Just this once' : c.name || c.ghost || 'New preset',
      labelClass: (s.m === 'ready' ? 'preset fade' : 'preset fade gone') + (s.tray ? ' turned' : ''),
      onceText: once.text,
      onceRange: once.range.replace(' min', ' minutes'),
      onceType: once.type,
      onceLook: (e) => e.target.select(),
      onceDone: once.done,
      onceKeys: (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.target.blur();
          this.put({ pop: '' });
        } else once.keys(e);
      },
      onceRef: (el) => {
        this.onceBox = el;
        this.settleOnce = el ? once.done : null;
      },
      newPreset: () => this.addPreset(),
      // settings
      lengths,
      ed: lengths.find((x) => x.id === s.edit) ?? lengths.find((x) => x.on),
      tray: s.tray,
      listOpen: s.tray && s.m === 'ready',
      choosing: !s.edit,
      editing: !!s.edit,
      listKeys: (e) => this.listKeys(e),
      shutEdit: () => this.shutEdit(),
      dropEdit: () => {
        this.dropPreset(this.S().edit);
        this.put({ edit: '' });
        this.toRow();
      },
      toggleTray: () => this.toggleTray(),
      dotsClass: c.n > 5 ? 'many' : '',
      addPreset: () => this.addPreset(),
      bellOn: s.bell === 'on',
      bellOff: s.bell === 'off',
      bellBlocked: s.bell === 'blocked',
      turnOnBell: () => this.put({ bell: 'on' }),
      bellHint: {
        on: "Shown while you're in another window. Your browser can turn them off.",
        off: "Tells you when a session ends while you're in another window.",
        blocked: 'Your browser is blocking these. Allow them from the icon beside the address.',
        none: 'Not available in this browser.',
      }[s.bell],
      saveCopy: () => this.say('Saved a copy to your downloads.'),
      addCopy: () => this.say('Added 48 sessions from your copy.'),
      chime: s.chime,
      swClass: loaded ? 'sw' : 'sw still',
      swShut: !loaded,
      toggleChime: () => loaded && this.put({ chime: !s.chime }),
      ring: () => this.ring(),
      keys: s.keys,
      toggleKeys: () => loaded && this.put({ keys: !s.keys }),
      keysClass: s.keys ? 'keys' : 'keys mute',
      themes: ['Light', 'Dark', 'Auto'].map((name) => ({ name, on: theme === name, pick: () => this.setTheme(name) })),
      thumbX: ['Light', 'Dark', 'Auto'].indexOf(theme) * 76,
      shortcuts: [
        ['Space', 'Start or pause'],
        ['S', 'Stop, or skip a break'],
        ['E', 'Pick a preset'],
        ['T', 'Pick a tag'],
        ['N', 'Open the notes'],
        ['D', 'Distraction-free'],
        ['Esc', "Close what's open"],
      ].map(([key, does]) => ({ key, does })),
      log: days[0].rows.map(row),
      days: days1.map((d) => ({ name: d.name, total: fmt(d.sum), rows: d.rows.map(row) })),
      week: wk.map(([d, m]) => {
        const t = d === 'Today';
        return {
          day: d,
          time: fmt(m),
          h: Math.max(3, Math.round((m / top) * 124)),
          bg: m ? (t ? 'var(--acc)' : 'var(--l2)') : 'var(--line)',
          ink: t ? 'var(--ink)' : 'var(--sub)',
          weight: t ? 600 : 400,
        };
      }),
      months: !isAll
        ? []
        : Array.from({ length: 26 }, (_, i) => {
            const d = Array.from({ length: 7 }, (_, k) => dayAt(from + i * 7 + k)).find((x) => x.getUTCDate() === 1);
            return d ? MON[d.getUTCMonth()] : '';
          }),
      cells: !isAll
        ? []
        : mins.slice(from, till + 1).map((m, i) => {
            const d = dayAt(from + i);
            return { bg: shade(m), tip: MON[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + (m ? fmt(m) : 'no sessions') };
          }),
    };
  }
}

Screen.start(Wellspent, SCREENS);
