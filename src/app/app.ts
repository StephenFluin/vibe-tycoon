import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  afterNextRender,
  signal,
  viewChild,
} from '@angular/core';
import {
  ACHIEVEMENTS,
  IMPLANTS,
  MODELS,
  NEWS,
  PRODUCERS,
  ProducerId,
  BELTS,
  LAPTOPS,
  STATIONS,
  Stage,
  StationId,
  Track,
  UPGRADES,
  UpgradeDef,
  VENUES,
  WIFI,
} from './game/content';
import { fmt, fmtTime } from './game/format';
import { Game, GameEvent, SAVE_KEY, TROPHY_VALUE_BONUS } from './game/game';
import { Sfx } from './game/sfx';
import { World } from './game/world';

interface Toast {
  id: number;
  text: string;
  tone: string;
}

type Qty = 1 | 10 | 'max';

const STAGE_UI: { id: Stage; emoji: string; name: string; key: string; out: string }[] = [
  { id: 'code', emoji: '✨', name: 'Build', key: '1', out: 'vibes waiting' },
  { id: 'test', emoji: '🧪', name: 'Test', key: '2', out: 'builds waiting' },
  { id: 'ship', emoji: '🚀', name: 'Ship', key: '4', out: '' },
];

const WORKING: Record<StationId, string> = {
  code: '✨ Prompting!',
  test: '🧪 Pasting errors back into the model!',
  ship: '🚀 Shipping!',
  lab: '🧠 Babysitting the training run!',
  bulb: '💡 Up the ladder, swapping the tube…',
};

const MAX_AWAY_SECONDS = 3600;

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="app" [class.shop-closed]="!shopOpen()" [attr.data-frame]="frame()">
      <main class="stage">
        <canvas #canvas></canvas>
        <div class="overlay" #overlay></div>

        <header class="topbar">
          <div class="stat cash">
            <span class="k">💵 Cash</span>
            <span class="v">\${{ fmt(game.cash) }}</span>
            <span class="s">+\${{ fmt(game.income) }}/s</span>
          </div>
          <div class="stat apm">
            <span class="k">📱 Apps / min</span>
            <span class="v">{{ fmt(game.appsPerMin) }}</span>
            <span class="s">{{ fmt(game.apps) }} shipped</span>
          </div>
          <div class="stat model">
            <span class="k">🧠 Model</span>
            <span class="v small">{{ game.model.name }}</span>
            <span class="s">\${{ fmt(game.appValue) }} per app</span>
          </div>
          <div class="tools">
            <span class="clock">⏱️ {{ fmtTime(game.time) }}</span>
            <button
              class="tool shop-btn"
              [class.on]="shopOpen()"
              [class.pulse]="!shopOpen() && deals() > 0"
              (click)="toggleShop()"
              title="Shop (Tab)"
            >
              🛒 Shop <kbd>Tab</kbd>
              @if (deals() > 0) {
                <i class="badge">{{ deals() }}</i>
              }
            </button>
            <button class="tool" (click)="showTrophies.set(true)" title="Trophies (T)">
              🏆 {{ game.achieved.size }}/{{ achievements.length }} <kbd>T</kbd>
            </button>
            <button
              class="tool"
              [class.on]="mouseLook()"
              (click)="toggleMouseLook()"
              title="Mouse look (M)"
            >
              🖱️ <kbd>M</kbd>
            </button>
            <button class="tool" (click)="toggleMute()" title="Sound">
              {{ muted() ? '🔇' : '🔊' }}
            </button>
            <button class="tool" (click)="reset()" title="Start over">
              {{ confirmReset() ? 'Really? ↺' : '↺' }}
            </button>
          </div>
        </header>

        <nav class="pipeline">
          @for (s of stages; track s.id) {
            <button
              class="chip"
              [class.bottleneck]="game.bottleneck === s.id"
              [class.here]="game.station === s.id"
              [class.fire]="game.incident?.stage === s.id"
              (click)="goTo(s.id)"
            >
              <span class="ico">{{ game.incident?.stage === s.id ? '🔥' : s.emoji }}</span>
              <span class="txt">
                <b
                  >{{ s.name }} <kbd>{{ s.key }}</kbd></b
                >
                <span>{{ fmt(game.rates[s.id]) }}/s</span>
                @if (s.id !== 'code') {
                  <span class="wait">📥 {{ fmt(s.id === 'test' ? game.inbox : game.dock) }}</span>
                }
              </span>
              @if (game.bottleneck === s.id) {
                <i class="tag">slowest</i>
              }
            </button>
            @if (!$last) {
              <span
                class="pipe"
                [class.jam]="s.id === 'code' ? game.wifiJam : game.beltJam"
                [title]="linkTitle(s.id)"
              >
                <span class="arrow">{{ carrier(s.id) }}</span>
                <span class="buf">{{ fmt(s.id === 'code' ? game.desk : game.outbox) }}</span>
                @if ((s.id === 'code' ? game.wifiTier : game.beltTier) > 0) {
                  <span class="link">{{ linkRate(s.id) }}</span>
                }
              </span>
            }
          }
        </nav>

        <div class="banners">
          @if (game.incident; as inc) {
            <button class="banner bad" (click)="goTo(inc.stage)">
              <b>🚨 {{ inc.text }}</b>
              <span
                >Run to {{ inc.stage.toUpperCase() }} and mash to fix it! ({{
                  ceil(inc.ttl)
                }}s)</span
              >
              <span class="bar"><i [style.width.%]="inc.fix * 100"></i></span>
            </button>
          }
          @if (game.vc; as vc) {
            <div class="banner good">
              <b>💰 An investor is wandering the office!</b>
              <span>Bump into them before they leave ({{ ceil(vc.ttl) }}s)</span>
            </div>
          }
          @if (game.training !== null && game.nextModel; as next) {
            <button class="banner brain" (click)="goTo('lab')">
              <b>🧠 Training {{ next.name }}… {{ floor(game.trainingProgress * 100) }}%</b>
              <span>{{
                game.station === 'lab'
                  ? 'You are babysitting it: 3× faster!'
                  : 'Stand at TRAIN to make it 3× faster'
              }}</span>
              <span class="bar"><i [style.width.%]="game.trainingProgress * 100"></i></span>
            </button>
          }
          @if (game.bulbFlickering) {
            <button class="banner bulb" (click)="goTo('bulb')">
              <b>💡 That light is flickering again</b>
              <span>{{
                game.station === 'bulb'
                  ? 'Swapping the tube… mash!'
                  : 'Change the bulb for +10% bot speed (click to walk over)'
              }}</span>
              @if (game.station === 'bulb') {
                <span class="bar"><i [style.width.%]="game.bulbFix * 100"></i></span>
              }
            </button>
          }
          @if (game.caffeine > 0) {
            <div class="banner coffee">
              <b>☕ CAFFEINE RUSH {{ ceil(game.caffeine) }}s</b>
              <span>{{
                game.caffeineShakes
                  ? 'Hands ×2, legs ×1.4, heartbeat ×9'
                  : 'Hands ×2, legs ×1.4, hands steady (tolerance)'
              }}</span>
            </div>
          }
        </div>

        <div class="toasts">
          @for (t of toasts(); track t.id) {
            <div class="toast" [class]="'toast ' + t.tone">{{ t.text }}</div>
          }
        </div>

        <div class="action">
          @if (game.hauling) {
            <div class="laptop" [class.full]="game.laptopLoad >= game.laptopCap * 0.999">
              <b>💻 {{ fmt(floor(game.laptopLoad)) }}/{{ fmt(game.laptopCap) }}</b>
              <span class="bar">
                <i class="code" [style.width.%]="(game.laptop.code / game.laptopCap) * 100"></i>
                <i class="built" [style.width.%]="(game.laptop.builds / game.laptopCap) * 100"></i>
              </span>
            </div>
          }
          <div class="hint">{{ hint() }}</div>
          @if (game.station) {
            <button class="mash" (pointerdown)="mash($event)">MASH! <kbd>space</kbd></button>
          }
        </div>

        @if (consoleOpen()) {
          <form class="console" (submit)="runCheat($event)">
            @for (line of consoleLog(); track $index) {
              <div class="log">{{ line }}</div>
            }
            <label>
              <span>&gt;</span>
              <input
                #cheat
                type="text"
                autocomplete="off"
                spellcheck="false"
                placeholder="type a code word… (help lists them, ~ closes)"
              />
            </label>
          </form>
        }

        <div class="ticker">
          <span class="badge">NEWS</span>
          @for (n of news(); track n.id) {
            <span class="line">{{ n.text }}</span>
          }
        </div>
      </main>

      <aside class="shop">
        <div class="shop-head">
          <h1 class="logo">Vibe Tycoon <small>an incremental game about the AI era</small></h1>
          <button class="close" (click)="toggleShop()" title="Close shop (Tab)">✕</button>
        </div>

        <section>
          <h2>
            💻 Laptop
            <small>{{ laptops[game.laptopTier].name }} · carries {{ fmt(game.laptopCap) }}</small>
          </h2>
          @if (game.nextLaptop; as l) {
            <button
              class="item"
              [class.afford]="game.cash >= l.cost"
              [disabled]="game.cash < l.cost"
              (click)="buy(game.buyLaptop())"
            >
              <span class="emoji">💻</span>
              <span class="body">
                <b>{{ l.name }}</b>
                <small>{{ l.desc }}</small>
                <small class="fx">Carries {{ fmt(l.cap) }} apps · ×1.25 your hands</small>
              </span>
              <span class="cost">\${{ fmt(l.cost) }}</span>
            </button>
          } @else {
            <div class="card"><small>The best laptop money can buy. It is mostly fans.</small></div>
          }
        </section>

        <section>
          <h2>📶 Network <small>moves work between stations by itself</small></h2>
          @if (game.nextWifi; as w) {
            <button
              class="item rules"
              [class.afford]="game.cash >= w.cost"
              [disabled]="game.cash < w.cost"
              (click)="buy(game.buyWifi())"
            >
              <span class="emoji">📶</span>
              <span class="body">
                <b>{{ w.name }}</b>
                <small>{{ w.desc }}</small>
                <small class="fx"
                  >BUILD ➜ TEST: {{ linkText(w.rate) }} (now {{ linkText(game.wifiRate) }})</small
                >
              </span>
              <span class="cost">\${{ fmt(w.cost) }}</span>
            </button>
          }
          @if (game.nextBelt; as b) {
            <button
              class="item rules"
              [class.afford]="game.cash >= b.cost"
              [disabled]="game.cash < b.cost"
              (click)="buy(game.buyBelt())"
            >
              <span class="emoji">🛤️</span>
              <span class="body">
                <b>{{ b.name }}</b>
                <small>{{ b.desc }}</small>
                <small class="fx"
                  >TEST ➜ SHIP: {{ linkText(b.rate) }} (now {{ linkText(game.beltRate) }})</small
                >
              </span>
              <span class="cost">\${{ fmt(b.cost) }}</span>
            </button>
          }
          @if (!game.hauling) {
            <div class="card">
              <small>Everything moves itself. Your laptop is now a very expensive tray.</small>
            </div>
          }
        </section>

        <section>
          <h2>
            🏢 HQ <small>{{ venues[game.venue].emoji }} {{ venues[game.venue].name }}</small>
          </h2>
          @if (game.nextVenue; as v) {
            <button
              class="item big"
              [class.afford]="game.cash >= v.cost"
              [disabled]="game.cash < v.cost"
              (click)="buy(game.buyVenue())"
            >
              <span class="emoji">{{ v.emoji }}</span>
              <span class="body">
                <b>Move to {{ v.name }}</b>
                <small>{{ v.tagline }}</small>
                <small class="fx"
                  >Your bots stay behind. New hires: ×{{ v.botSpeed }} faster, ×{{
                    v.botCost
                  }}
                  pricier · room for {{ room(v.botCap) }} of each</small
                >
              </span>
              <span class="cost">\${{ fmt(v.cost) }}</span>
            </button>
          } @else {
            <div class="card"><small>There is nowhere higher to go. Literally.</small></div>
          }
        </section>

        <section>
          <h2>🧠 Model</h2>
          <div class="card current">
            <b>{{ game.model.name }}</b>
            <small>{{ game.model.tagline }}</small>
          </div>
          @if (game.nextModel; as next) {
            <button
              class="item big"
              [class.afford]="game.training === null && game.cash >= next.cost"
              [disabled]="game.training !== null || game.cash < next.cost"
              (click)="buy(game.buyModel())"
            >
              <span class="emoji">🎓</span>
              <span class="body">
                <b>Train {{ next.name }}</b>
                <small>{{ next.tagline }}</small>
                <small class="fx"
                  >×{{ next.speed }} speed for everyone · ×{{ next.value }} app value</small
                >
                @if (game.training !== null) {
                  <span class="bar"><i [style.width.%]="game.trainingProgress * 100"></i></span>
                }
              </span>
              <span class="cost">{{
                game.training !== null ? 'training…' : '$' + fmt(next.cost)
              }}</span>
            </button>
          } @else {
            <div class="card">
              <small>This is as smart as it gets. It is a little scary.</small>
            </div>
          }
        </section>

        <section>
          <h2>
            🤖 Bots
            <span class="qty">
              @for (q of qtys; track q) {
                <button [class.on]="qty() === q" (click)="qty.set(q)">
                  {{ q === 'max' ? 'MAX' : '×' + q }}
                </button>
              }
            </span>
          </h2>
          @for (p of producers; track p.id) {
            @if (game.producerUnlocked(p.id)) {
              <button
                class="item"
                [class.afford]="!full(p.id) && game.cash >= game.producerCost(p.id, amount(p.id))"
                [disabled]="full(p.id) || game.cash < game.producerCost(p.id, amount(p.id))"
                (click)="buy(game.buyProducer(p.id, amount(p.id)))"
              >
                <span class="emoji">{{ p.emoji }}</span>
                <span class="body">
                  <b
                    >{{ p.name }}
                    <i class="count">{{ game.counts[p.id] }}/{{ room(game.cap(p.id)) }}</i></b
                  >
                  <small>{{ p.desc }}</small>
                  @if (p.stage) {
                    <small class="fx">each {{ p.stage }}s {{ fmt(game.perBot(p.id)) }}/s</small>
                  } @else {
                    <small class="fx">bots currently ×{{ game.rackMult.toFixed(2) }} speed</small>
                  }
                </span>
                <span class="cost">
                  @if (full(p.id)) {
                    FULL <i>bigger HQ needed</i>
                  } @else {
                    @if (amount(p.id) > 1) {
                      <i>×{{ amount(p.id) }}</i>
                    }
                    \${{ fmt(game.producerCost(p.id, amount(p.id))) }}
                  }
                </span>
              </button>
            } @else if (firstLocked() === p.id) {
              <div class="item locked">
                <span class="emoji">🔒</span>
                <span class="body"
                  ><b>???</b><small>Earn \${{ fmt(p.unlockAt) }} total to unlock.</small></span
                >
              </div>
            }
          }
        </section>

        <section>
          <h2>
            🛠️ Upgrades <small>{{ game.owned.size }}/{{ upgradeCount }}</small>
          </h2>
          @for (u of upgrades(); track u.id) {
            <button
              class="item"
              [class.afford]="game.cash >= u.cost"
              [class.win]="u.win"
              [class.rules]="!!u.note"
              [disabled]="game.cash < u.cost"
              (click)="buy(game.buyUpgrade(u.id))"
            >
              <span class="emoji">{{ u.emoji }}</span>
              <span class="body">
                <b>{{ u.name }}</b>
                <small>{{ u.desc }}</small>
                <small class="fx">{{ fx(u) }}</small>
              </span>
              <span class="cost">\${{ fmt(u.cost) }}</span>
            </button>
          } @empty {
            <div class="card"><small>Nothing new yet. Go make money.</small></div>
          }
        </section>

        <section>
          <h2>🦾 Body <small>cybernetic implants</small></h2>
          @for (t of implants; track t.id) {
            @if (game.nextImplant(t.id); as lvl) {
              <button
                class="item"
                [class.afford]="game.cash >= lvl.cost"
                [disabled]="game.cash < lvl.cost"
                (click)="buy(game.buyImplant(t.id))"
              >
                <span class="emoji">{{ t.emoji }}</span>
                <span class="body">
                  <b>{{ lvl.name }}</b>
                  <small>{{ lvl.desc }}</small>
                  <small class="fx">{{ t.title }}: {{ t.effect }}</small>
                  <span class="pips">
                    @for (l of t.levels; track $index) {
                      <i [class.on]="$index < game.implants[t.id]"></i>
                    }
                  </span>
                </span>
                <span class="cost">\${{ fmt(lvl.cost) }}</span>
              </button>
            } @else {
              <div class="item locked">
                <span class="emoji">{{ t.emoji }}</span>
                <span class="body"
                  ><b>{{ t.title }}: fully upgraded</b
                  ><small>No original parts remain.</small></span
                >
              </div>
            }
          }
        </section>
        <footer>
          Auto-saves. Tab opens and closes this shop · click the world to grab the mouse · WASD walk
          · 1-4 auto-walk · space to mash.
        </footer>
      </aside>

      @if (showIntro()) {
        <div class="modal">
          <div class="sheet">
            <h1>Vibe Tycoon</h1>
            <p>
              It is the dawn of the AI era. You have a garage, a keyboard, and posture that a
              chiropractor would describe as "a cry for help".
            </p>
            <ol>
              <li>
                <b>BUILD</b> — walk to the desk and start prompting. Apps appear on your laptop.
              </li>
              <li>
                <b>TEST</b> — carry the laptop over and paste the error messages back into the model
                until it stops yelling.
              </li>
              <li><b>SHIP</b> — carry whatever survived to the launch pad. Get paid.</li>
            </ol>
            <p>
              Buy a bigger laptop, then bots, then Wi-Fi so nobody has to carry anything. Train
              smarter models, bolt cybernetics onto your body, move out of the garage, and scale up
              until you are shipping <b>millions of apps per minute</b>.
            </p>
            <p class="keys">
              Click the world to grab the mouse and look around · <kbd>W</kbd><kbd>A</kbd
              ><kbd>S</kbd><kbd>D</kbd> walk · <kbd>Esc</kbd> frees the cursor for the shop ·
              <kbd>1</kbd>-<kbd>4</kbd> or click a station to auto-walk there · <kbd>space</kbd> to
              work harder
            </p>
            <button class="go" (click)="showIntro.set(false)">Let's vibe ➜</button>
          </div>
        </div>
      }

      @if (showComplete()) {
        <div class="modal">
          <div class="sheet finale gold">
            <h1>🏆 Every. Single. Trophy.</h1>
            <p>
              All {{ achievements.length }} of them. You booped the cat, you changed the bulb, you
              kicked the yoga ball more than was strictly necessary. The trophy case is full.
            </p>
            <div class="bigtime">
              <small>playtime at the last trophy</small>
              <b>{{ fmtTime(game.allTrophiesAt) }}</b>
            </div>
            <div class="stats">
              @for (st of finalStats(); track st[0]) {
                <div>
                  <b>{{ st[1] }}</b
                  ><small>{{ st[0] }}</small>
                </div>
              }
            </div>
            <button class="go" (click)="showComplete.set(false)">Flex later</button>
            <button class="go ghost" (click)="showComplete.set(false); showTrophies.set(true)">
              Admire the case
            </button>
          </div>
        </div>
      }

      @if (showTrophies()) {
        <div class="modal" (click)="showTrophies.set(false)">
          <div class="sheet wide" (click)="$event.stopPropagation()">
            <h1>
              🏆 Trophies {{ game.achieved.size }}/{{ achievements.length }}
              <small class="shortcut"><kbd>T</kbd> toggles · <kbd>Esc</kbd> closes</small>
            </h1>
            <p>
              Each trophy makes every app worth +{{ trophyBonus }}% more. Currently +{{
                game.achieved.size * trophyBonus
              }}%.
            </p>
            <div class="trophies">
              @for (a of achievements; track a.id) {
                <div class="trophy" [class.got]="game.achieved.has(a.id)">
                  <span class="emoji">{{
                    game.achieved.has(a.id) ? a.emoji : a.secret ? '❓' : '🔒'
                  }}</span>
                  <b>{{ a.secret && !game.achieved.has(a.id) ? '???' : a.name }}</b>
                  <small>{{
                    a.secret && !game.achieved.has(a.id) ? 'A secret. Poke around.' : a.desc
                  }}</small>
                </div>
              }
            </div>
            <button class="go" (click)="showTrophies.set(false)">Back to work</button>
          </div>
        </div>
      }

      @if (showWin()) {
        <div class="modal">
          <div class="sheet finale">
            <h1>🌌 You shipped The Last App</h1>
            <p>
              Every app that will ever be needed now exists. The bots high-five. The Omnimodel says
              "nice". You close the laptop.
            </p>
            <div class="bigtime">
              <small>total playtime</small>
              <b>{{ fmtTime(game.wonAt) }}</b>
              @if (game.cheated) {
                <small>(with a little help from the ~ console)</small>
              }
            </div>
            <div class="stats">
              @for (st of finalStats(); track st[0]) {
                <div>
                  <b>{{ st[1] }}</b
                  ><small>{{ st[0] }}</small>
                </div>
              }
            </div>
            <p>Humanity's to-do list: ✅ done. You may now touch grass.</p>
            <button class="go" (click)="showWin.set(false)">Keep vibing</button>
            <button class="go ghost" (click)="hardReset()">New game ↺</button>
          </div>
        </div>
      }
    </div>
  `,
  imports: [],
})
export class App implements OnDestroy {
  protected readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  protected readonly overlay = viewChild.required<ElementRef<HTMLElement>>('overlay');

  protected readonly game = new Game();
  private readonly sfx = new Sfx();
  private world?: World;

  /** bumped a few times a second by the world; everything in the template re-reads the game then */
  protected readonly frame = signal(0);
  protected readonly toasts = signal<Toast[]>([]);
  /** always one item; the id changes so the line re-animates */
  protected readonly news = signal([{ id: 0, text: NEWS[0].text }]);
  protected readonly showIntro = signal(true);
  protected readonly shopOpen = signal(false);
  protected readonly consoleOpen = signal(false);
  protected readonly consoleLog = signal<string[]>([]);
  protected readonly consoleInput = viewChild<ElementRef<HTMLInputElement>>('cheat');
  /** whether the mouse was locked when the shop opened, so closing it can grab the mouse again */
  private relock = false;
  protected readonly showWin = signal(false);
  protected readonly showComplete = signal(false);
  protected readonly showTrophies = signal(false);
  protected readonly confirmReset = signal(false);
  protected readonly muted = signal(this.sfx.muted);
  protected readonly qty = signal<Qty>(1);

  protected readonly stages = STAGE_UI;
  protected readonly producers = PRODUCERS;
  protected readonly implants = IMPLANTS;
  protected readonly laptops = LAPTOPS;
  protected readonly wifi = WIFI;
  protected readonly belts = BELTS;
  protected readonly venues = VENUES;
  protected readonly achievements = ACHIEVEMENTS;
  protected readonly qtys: Qty[] = [1, 10, 'max'];
  protected readonly upgradeCount = UPGRADES.length;
  protected readonly trophyBonus = TROPHY_VALUE_BONUS * 100;
  protected readonly fmt = fmt;
  protected readonly fmtTime = fmtTime;
  protected readonly ceil = Math.ceil;
  protected readonly floor = Math.floor;

  private toastId = 0;
  private timers: ReturnType<typeof setInterval>[] = [];
  private readonly save = () => {
    try {
      localStorage.setItem(SAVE_KEY, this.game.serialize());
    } catch {}
  };

  constructor() {
    afterNextRender(() => this.boot());
  }

  private boot() {
    let away = 0;
    try {
      const saved = localStorage.getItem(SAVE_KEY);
      if (saved) {
        const savedAt = this.game.load(saved);
        if (savedAt) {
          away = Math.min(MAX_AWAY_SECONDS, (Date.now() - savedAt) / 1000);
          this.showIntro.set(false);
        }
      }
    } catch {}

    this.world = new World(
      this.canvas().nativeElement,
      this.overlay().nativeElement,
      this.game,
      this.sfx,
      {
        onEvent: (e) => this.onEvent(e),
        onRefresh: () => this.frame.update((n) => n + 1),
        // clicking back into the world means "I'm playing": put every panel away
        onLocked: () => this.closeMenus(),
      },
    );
    if (away > 5) this.world.fastForward(away);
    this.world.start();
    // handy from the devtools console: vibe.game.cash = 1e9, etc.
    (window as unknown as { vibe: unknown }).vibe = { game: this.game, world: this.world };

    this.timers.push(setInterval(this.save, 10_000));
    this.timers.push(setInterval(() => this.nextNews(), 9_000));
    window.addEventListener('pagehide', this.save);
    window.addEventListener('keydown', this.onKey);
    document.addEventListener('visibilitychange', this.save);
  }

  private readonly onKey = (e: KeyboardEvent) => {
    if (e.code === 'Backquote') {
      e.preventDefault();
      if (!e.repeat) this.toggleConsole();
      return;
    }
    if (this.consoleOpen() || (e.target as HTMLElement | null)?.tagName === 'INPUT') {
      if (e.code === 'Escape') this.toggleConsole();
      // Tab from the console: put the console away and bring up the shop
      if (e.code === 'Tab') {
        e.preventDefault();
        if (this.consoleOpen()) this.toggleConsole();
        if (!this.shopOpen()) this.toggleShop();
      }
      return;
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      if (!e.repeat) this.toggleShop();
    } else if (e.code === 'KeyT' && !e.repeat) {
      this.showTrophies.update((v) => !v);
      if (this.showTrophies()) this.world?.releaseMouse();
    } else if (e.code === 'Escape') {
      if (this.showTrophies()) this.showTrophies.set(false);
      else if (this.showWin()) this.showWin.set(false);
      else if (this.shopOpen() && !this.mouseLook()) this.toggleShop();
    }
  };

  ngOnDestroy() {
    this.timers.forEach(clearInterval);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('pagehide', this.save);
    document.removeEventListener('visibilitychange', this.save);
    this.world?.dispose();
  }

  private onEvent(e: GameEvent) {
    switch (e.kind) {
      case 'toast':
        this.toast(e.text, e.tone ?? 'plain');
        break;
      case 'vc':
        this.toast(`💰 ${e.text} +$${fmt(e.amount)}`, 'good');
        break;
      case 'tier':
        this.toast(`🧠 ${MODELS[e.tier].name} is online! ${MODELS[e.tier].tagline}`, 'big');
        this.nextNews();
        break;
      case 'venue':
        this.toast(
          `📦 Welcome to ${VENUES[e.level].name}. The old bots stayed behind; bots hired here are ×${VENUES[e.level].botSpeed} faster.`,
          'big',
        );
        break;
      case 'achievement': {
        const a = ACHIEVEMENTS.find((x) => x.id === e.id);
        if (a) this.toast(`🏆 ${a.name} — ${a.desc}`, 'trophy');
        break;
      }
      case 'win':
        this.showWin.set(true);
        this.save();
        break;
      case 'alltrophies':
        this.showComplete.set(true);
        this.save();
        break;
    }
  }

  private toast(text: string, tone: string) {
    const id = ++this.toastId;
    this.toasts.update((list) => [...list.slice(-3), { id, text, tone }]);
    setTimeout(() => this.toasts.update((list) => list.filter((t) => t.id !== id)), 6000);
  }

  private nextNews() {
    const [current] = this.news();
    const tier = this.game.tier;
    const pool = NEWS.filter(
      (n) => n.tier <= tier && n.tier >= tier - 2 && n.text !== current.text,
    );
    this.news.set([
      { id: current.id + 1, text: pool[Math.floor(Math.random() * pool.length)].text },
    ]);
  }

  // ---------------------------------------------------------------- template helpers

  protected goTo(id: StationId) {
    this.world?.goTo(id);
  }

  protected mash(e: Event) {
    e.preventDefault();
    this.world?.tap();
  }

  protected buy(ok: boolean) {
    if (!ok) this.sfx.nope();
    // keep focus off the shop so mashing space never re-buys the last thing clicked
    (document.activeElement as HTMLElement | null)?.blur();
  }

  /** How many bots one click buys with the current ×1 / ×10 / MAX setting. */
  protected amount(id: ProducerId): number {
    const q = this.qty();
    const room = this.game.cap(id) - this.game.counts[id];
    return Math.max(1, q === 'max' ? this.game.maxAffordable(id) : Math.min(q, room));
  }

  protected full(id: ProducerId): boolean {
    return this.game.counts[id] >= this.game.cap(id);
  }

  protected room(cap: number): string {
    return isFinite(cap) ? String(cap) : '∞';
  }

  /** What moves work onward from a station: your legs, until you buy something better. */
  protected carrier(stage: Stage): string {
    return stage === 'code'
      ? this.game.wifiTier > 0
        ? '📶'
        : '🚶'
      : this.game.beltTier > 0
        ? '🛤️'
        : '🚶';
  }

  protected linkRate(stage: Stage): string {
    return this.linkText(stage === 'code' ? this.game.wifiRate : this.game.beltRate);
  }

  protected linkText(rate: number): string {
    return isFinite(rate) ? `${fmt(rate)}/s` : 'everything, instantly';
  }

  /** Hover text for the arrows between stations: what is doing the moving, and how fast. */
  protected linkTitle(stage: Stage): string {
    const g = this.game;
    const code = stage === 'code';
    const tier = code ? g.wifiTier : g.beltTier;
    const link = code ? WIFI[tier] : BELTS[tier];
    const flow = code ? g.linkFlow.wifi : g.linkFlow.belt;
    const waiting = code ? g.desk : g.outbox;
    const what = code ? 'fresh builds' : 'tested builds';
    if (tier === 0)
      return `${link.name}: ${what} only moves when you carry it. ${fmt(waiting)} waiting.`;
    return `${link.name}: up to ${this.linkText(link.rate)}, moving ${fmt(flow)}/s right now. ${fmt(waiting)} ${what} waiting.`;
  }

  protected firstLocked(): ProducerId | undefined {
    return PRODUCERS.find((p) => !this.game.producerUnlocked(p.id))?.id;
  }

  protected upgrades(): UpgradeDef[] {
    return UPGRADES.filter((u) => this.game.upgradeVisible(u)).sort((a, b) => a.cost - b.cost);
  }

  protected fx(u: UpgradeDef): string {
    if (u.win) return 'Finishes the game. No pressure.';
    if (u.note) return u.note;
    const names: Record<string, string> = {
      manual: 'your hands',
      coder: 'Code Monkeys',
      tester: 'QA Gremlins',
      drone: 'Deploy Drones',
      bots: 'all bots',
      rack: 'GPU rack bonus',
      value: 'app value',
    };
    return Object.entries(u.fx)
      .map(([k, v]) => `×${v} ${names[k]}`)
      .join(' · ');
  }

  protected hint(): string {
    const g = this.game;
    if (g.incident && g.station === g.incident.stage) return '🧯 Fixing it… MASH!';
    if (g.station === 'bulb')
      return g.bulbFlickering
        ? '💡 Changing the bulb… mash SPACE!'
        : '💡 The light is fine now. Honestly, well done.';
    if (g.station === 'lab' && g.training === null) {
      if (!g.nextModel) return '🧠 It knows you are standing here.';
      return g.cash >= g.nextModel.cost
        ? `🧠 Press SPACE to start training ${g.nextModel.name} ($${fmt(g.nextModel.cost)}). Stay here and it trains 3× faster.`
        : `🧠 This is where models level up. ${g.nextModel.name} costs $${fmt(g.nextModel.cost)}; once it is training, standing here makes it 3× faster.`;
    }
    // while the network cannot move everything, tell the player what their laptop is for
    if (g.hauling) {
      const lap = g.laptop;
      const full = g.laptopLoad >= g.laptopCap * 0.999;
      const load = `${fmt(Math.floor(g.laptopLoad))}/${fmt(g.laptopCap)}`;
      if (g.station === 'code' && !g.wifiUnlimited) {
        return full
          ? '💻 Laptop full of fresh builds! Carry them to TEST (press 2).'
          : `✨ Prompting apps onto your laptop… ${load}. Mash SPACE to prompt faster.`;
      }
      if (g.station === 'test') {
        if (full && lap.builds >= 1 && !g.beltUnlimited)
          return '💻 Laptop full of tested builds! Carry them to SHIP (press 4).';
        if (g.inbox > 0.5 && g.counts.tester === 0)
          return '🧪 Pasting errors back into the model… mash SPACE! Fixed builds hop back onto your laptop.';
        if (g.inbox > 0.5) {
          // builds load the instant they exist; the wait is the gremlins still testing
          return `🧪 Gremlins are still testing ${fmt(Math.floor(g.inbox))}… each build hops onto your laptop as it finishes. Mash SPACE to help.`;
        }
        if (lap.builds >= 1 && !g.beltUnlimited)
          return '💻 Tested builds loaded. Carry them to SHIP (press 4).';
      }
      if (g.station === 'ship' && g.dock > 0.5 && g.counts.drone === 0)
        return '🚀 Shipping… mash SPACE!';
      if (!g.station) {
        if (lap.builds >= 1)
          return '👉 You are carrying tested builds. Take them to SHIP (press 4).';
        if (lap.code >= 1) {
          return full
            ? '👉 Your laptop is full of fresh builds. Take them to TEST (press 2).'
            : '👉 You are carrying fresh builds. Take them to TEST (press 2), or fill up at BUILD first.';
        }
        if (g.beltJam)
          return `🛤️ The ${this.belts[g.beltTier].name} only moves ${fmt(g.beltRate)}/s and builds are piling up at TEST. Upgrade it in the shop, or carry the overflow.`;
        if (g.wifiJam)
          return `📶 ${this.wifi[g.wifiTier].name} only moves ${fmt(g.wifiRate)}/s and fresh builds are piling up at BUILD. Upgrade it in the shop, or carry the overflow.`;
        if (!g.beltUnlimited && g.outbox >= 1) {
          return g.beltTier === 0 && g.outbox > g.laptopCap * 2
            ? '👉 Builds are piling up at TEST. Carry them, or buy something in the Network section so they move themselves.'
            : '👉 Tested builds are waiting at TEST. Go pick them up (press 2).';
        }
        if (!g.wifiUnlimited && g.desk >= 1)
          return '👉 Fresh builds are piling up at BUILD. Go pick them up (press 1).';
        if (g.apps < 1)
          return '👉 Step 1: walk up to the BUILD desk (press 1, click it, or WASD) and start prompting.';
      }
      if (g.wifiTier === 0 && g.desk > g.laptopCap * 3)
        return '📦 Builds are piling up faster than you can carry them. Bigger laptop, or buy Wi-Fi in the Network section so some of them move themselves.';
    }
    if (g.station) return WORKING[g.station] + ' Mash SPACE (or tap) to go faster.';
    if (this.mouseLook()) return '🖱️ Mouse-look on. Tab opens the shop, Esc frees the cursor.';
    return '🖱️ Click the world to look around with the mouse. WASD to walk · Tab for the shop.';
  }

  /** The numbers on the end-of-game screens. */
  protected finalStats(): [string, string][] {
    const g = this.game;
    return [
      ['apps shipped', fmt(g.apps)],
      ['cash earned', '$' + fmt(g.lifetime)],
      ['trophies', `${g.achieved.size}/${ACHIEVEMENTS.length}`],
      ['hq', VENUES[g.venue].name],
      ['model', g.model.name],
      ['carried by hand', fmt(g.stats.carried)],
      ['walked', fmt(g.stats.meters) + ' m'],
      ['cat boops', String(g.stats.boops)],
    ];
  }

  protected mouseLook(): boolean {
    return this.world?.mouseLook ?? false;
  }

  protected toggleMouseLook() {
    this.world?.toggleMouseLook();
  }

  /** Close the shop, console and trophy case, without trying to re-grab the mouse. */
  protected closeMenus() {
    this.relock = false;
    if (this.shopOpen()) this.shopOpen.set(false);
    if (this.consoleOpen()) {
      this.consoleOpen.set(false);
      if (this.world) this.world.typing = false;
    }
    this.showTrophies.set(false);
    (document.activeElement as HTMLElement | null)?.blur();
  }

  /** The ~ console: a little grey box at the bottom that takes code words. */
  protected toggleConsole() {
    const open = !this.consoleOpen();
    this.consoleOpen.set(open);
    if (this.world) this.world.typing = open;
    if (open) {
      this.world?.releaseMouse();
      // the input only exists after the next render; keep trying briefly until it does
      let tries = 0;
      const focus = () => {
        const el = this.consoleInput()?.nativeElement;
        if (el) el.focus();
        else if (tries++ < 10) setTimeout(focus, 16);
      };
      setTimeout(focus);
    } else {
      (document.activeElement as HTMLElement | null)?.blur();
    }
  }

  protected runCheat(e: Event) {
    e.preventDefault();
    const input = this.consoleInput()?.nativeElement;
    if (!input) return;
    const code = input.value.trim();
    input.value = '';
    if (!code) return;
    let result = this.game.cheat(code);
    if (code.toLowerCase() === 'fastforward') this.world?.fastForward(300);
    if (result === null) result = `"${code}" is not a thing. Try "help".`;
    else this.sfx.buy();
    this.consoleLog.update((log) => [...log.slice(-3), `> ${code}`, result!]);
  }

  /** The shop needs the cursor, so opening it lets go of the mouse; closing it grabs it back. */
  protected toggleShop() {
    const open = !this.shopOpen();
    this.shopOpen.set(open);
    if (open) {
      this.relock = this.mouseLook();
      this.world?.releaseMouse();
    } else if (this.relock) {
      this.relock = false;
      this.world?.grabMouse();
    }
    (document.activeElement as HTMLElement | null)?.blur();
  }

  /** How many things in the shop you could buy right now (for the badge on the shop button). */
  protected deals(): number {
    const g = this.game;
    let n = UPGRADES.filter((u) => g.upgradeVisible(u) && u.cost <= g.cash).length;
    if (g.nextLaptop && g.nextLaptop.cost <= g.cash) n++;
    if (g.nextVenue && g.nextVenue.cost <= g.cash) n++;
    if (g.nextModel && g.training === null && g.nextModel.cost <= g.cash) n++;
    for (const p of PRODUCERS) {
      if (g.producerUnlocked(p.id) && !this.full(p.id) && g.producerCost(p.id) <= g.cash) n++;
    }
    for (const t of IMPLANTS) {
      const lvl = g.nextImplant(t.id);
      if (lvl && lvl.cost <= g.cash) n++;
    }
    return n;
  }

  protected toggleMute() {
    this.sfx.toggle();
    this.muted.set(this.sfx.muted);
  }

  protected reset() {
    if (!this.confirmReset()) {
      this.confirmReset.set(true);
      setTimeout(() => this.confirmReset.set(false), 3000);
      return;
    }
    this.hardReset();
  }

  protected hardReset() {
    this.timers.forEach(clearInterval);
    window.removeEventListener('pagehide', this.save);
    document.removeEventListener('visibilitychange', this.save);
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {}
    location.reload();
  }
}
