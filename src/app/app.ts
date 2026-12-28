import {
  ChangeDetectionStrategy,
  effect,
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
  Stage,
  StationId,
  UPGRADES,
  UpgradeDef,
  VENUES,
  WIFI,
} from './game/content';
import { TUNE_STEP } from './game/content';
import { fmt, fmtTime, money, setCurrency } from './game/format';
import { Music, MusicMode } from './game/music';
import { Game, GameEvent, MAX_AWAY_SECONDS, SAVE_KEY, TROPHY_VALUE_BONUS } from './game/game';
import { Sfx } from './game/sfx';
import { PadMenu } from './game/gamepad';
import { BIND_LABELS, Binds, DEFAULT_BINDS } from './game/controls';
import { GFX_OPTIONS, Gfx, GfxId, gfxDefaults, gfxOff } from './game/fx';
import { VrItem, VrSection } from './game/vr';
import { World } from './game/world';
import { platform } from './platform';
import { VERSION } from './version';

interface Toast {
  id: number;
  text: string;
  tone: string;
}

type Qty = 1 | 10 | 'max';

const STAGE_UI: { id: Stage; emoji: string; name: string; key: string }[] = [
  { id: 'code', emoji: '✨', name: 'Build', key: '1' },
  { id: 'test', emoji: '🧪', name: 'Test', key: '2' },
  { id: 'ship', emoji: '🚀', name: 'Ship', key: '4' },
];

/** how many device pixels get drawn per CSS pixel, at most: the biggest single cost on a dense screen */
const SHARPNESS = [
  { id: 'sharp', name: 'Sharp', hint: 'every pixel the screen has (up to 2×)', max: 2 },
  { id: 'balanced', name: 'Balanced', hint: 'a little softer, much faster', max: 1.5 },
  { id: 'fast', name: 'Fast', hint: 'softest: for slow devices', max: 1 },
] as const;
type Sharpness = (typeof SHARPNESS)[number]['id'];

const SIGN: Record<Stage, string> = { code: 'BUILD', test: 'TEST', ship: 'SHIP' };

/** Things on screen that are not there on day one; each turns up when it first means something. */
type Reveal =
  'apm' | 'model' | 'clock' | 'shop' | 'trophies' | 'news' | 'bodycam' | 'network' | 'hq' | 'body';

/** ...and with a controller in hand, about sticks and its A button. */
function forPad(hint: string, a: string): string {
  return hint.replace(' — WASD, or click it', ' — left stick').replace('mash SPACE', `mash ${a}`);
}

/** "Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)" is a lot; keep the name. */
function padLabel(id: string): string {
  return id
    .replace(/\s*\(.*$/, '')
    .trim()
    .slice(0, 40);
}

/** ...and in a headset, about the things in your hands. */
function forVr(hint: string): string {
  return hint
    .replace(' — WASD, or click it', ' — left stick, or point at it and pull the trigger')
    .replace('mash SPACE', 'mash A, X or a trigger');
}

/** The hints are written for a keyboard; on a touch screen they talk about thumbs instead. */
function forThumbs(hint: string): string {
  return hint
    .replace(' — WASD, or click it', ' — tap it, or steer with your left thumb')
    .replace('mash SPACE', 'tap MASH');
}

/** Everyone on the project, in order of appearance. It is a small team. */
/** the index of the credits' waltz in the synth's style list */
const CREDITS_TUNE = 5;

const CREDITS = [
  'Chief Vibe Officer',
  'Lead Prompt Whisperer',
  'Head of Monkeys',
  'Gremlin Wrangler',
  'Drone Air Traffic Control',
  'Director of Laptop Carrying',
  'Wi-Fi Password Custodian',
  'Senior Rubber Duck Liaison',
  'Principal Div Centerer',
  'RLHF Thumb Operator',
  'VP of Yoga Ball Kicking',
  'Light Bulb Changer (C-Grade)',
  'Cat Boop Coordinator',
  'Executive Pizza Box Stacker',
  'Caffeine Tolerance Consultant',
  'Minister of Moving Day',
  'Investor Collision Specialist',
  'Sky-Deck Helipad Painter',
  'Person Who Named It "Vibe Tower"',
  'Stunt Double for the Rocket',
];

const SETTINGS_KEY = 'vibe-tycoon-settings';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="app"
      [class.shop-closed]="!shopOpen()"
      [class.cinematic]="credit() !== null"
      [class.no-bodycam]="!has('bodycam')"
      [class.no-news]="!has('news')"
      [attr.data-frame]="frame()"
    >
      <main class="stage">
        <canvas #canvas></canvas>
        <div class="overlay" #overlay></div>
        @if (showFps()) {
          <div class="fps">{{ fps() }}</div>
        }
        @if (shopOpen()) {
          <div class="shop-backdrop" (pointerdown)="dismissShop($event)"></div>
        }

        <header class="topbar">
          <div class="stat cash">
            <span class="k">💵 Cash</span>
            <span class="v">{{ money(game.cash) }}</span>
            @if (has('apm')) {
              <span class="s">+{{ money(game.income) }}/s</span>
            }
          </div>
          @if (has('apm')) {
            <div class="stat apm reveal">
              <span class="k">📱 Apps / min</span>
              <span class="v">{{ fmt(game.appsPerMin) }}</span>
              <span class="s">{{ fmt(game.apps) }} shipped</span>
            </div>
          }
          @if (has('model')) {
            <div class="stat model reveal">
              <span class="k">🧠 Model</span>
              <span class="v small">{{ game.model.name }}</span>
              <span class="s">{{ money(game.appValue) }} per app</span>
            </div>
          }
          <div class="tools">
            @if (has('clock')) {
              <span class="clock reveal" title="Time played">⏱️ {{ fmtTime(game.time) }}</span>
            }
            @if (has('shop')) {
              <button
                class="tool shop-btn reveal"
                [class.on]="shopOpen()"
                [class.pulse]="!shopOpen() && deals() > 0"
                (click)="toggleShop()"
                title="Shop (Tab)"
              >
                🛒 Shop <kbd>{{ key('shop') }}</kbd>
                @if (deals() > 0) {
                  <i class="badge">{{ deals() }}</i>
                }
              </button>
            }
            @if (has('trophies')) {
              <button class="tool reveal" (click)="openTrophies()" title="Trophies (T)">
                🏆 {{ game.achieved.size }}/{{ achievements.length }}
                <kbd>{{ key('trophies') }}</kbd>
              </button>
            }
            @if (vrSupported()) {
              <button class="tool" (click)="enterVr()" title="Play in your VR headset">
                🥽 VR
              </button>
            }
            <button class="tool" (click)="openSettings()" title="Settings (O or Esc)">
              ⚙️ <kbd>{{ key('settings') }}</kbd>
            </button>
          </div>
        </header>

        <nav class="pipeline">
          @for (s of stages; track s.id) {
            <button
              class="chip"
              [class.bottleneck]="game.bottleneck === s.id"
              [class.here]="game.station === s.id"
              [class.next]="game.nextStop === s.id"
              [class.fire]="game.incident?.stage === s.id"
              (click)="goTo(s.id)"
            >
              <span class="ico">{{ game.incident?.stage === s.id ? '🔥' : s.emoji }}</span>
              <span class="txt">
                <b
                  >{{ s.name }} <kbd class="no-pad">{{ s.key }}</kbd></b
                >
                @if (game.rates[s.id] > 0.05) {
                  <span class="speed">⚡ {{ fmt(game.rates[s.id]) }} {{ unitOf[s.id] }}/s</span>
                }
                @if (waitingIn(s.id) >= 1 || waitingOut(s.id) >= 1 || linkRate(s.id)) {
                  <span class="flow">
                    @if (s.id !== 'code' && waitingIn(s.id) >= 1) {
                      <span class="in" title="Queued here, waiting to be worked on"
                        >📥 {{ fmt(waitingIn(s.id)) }} <small>in</small></span
                      >
                    }
                    @if (s.id !== 'ship' && (waitingOut(s.id) >= 1 || linkRate(s.id))) {
                      <span
                        class="out"
                        [class.jam]="s.id === 'code' ? game.wifiJam : game.beltJam"
                        [title]="linkTitle(s.id)"
                        >📦 {{ fmt(waitingOut(s.id)) }} <small>out</small>
                        <i>{{ carrier(s.id) }}{{ linkRate(s.id) }}</i></span
                      >
                    }
                  </span>
                }
              </span>
              @if (game.bottleneck === s.id) {
                <i class="tag">slowest</i>
              }
            </button>
            @if (!$last) {
              <span class="pipe" [class.jam]="s.id === 'code' ? game.wifiJam : game.beltJam"
                >▸</span
              >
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
                  ? 'Nothing to do but wait; judge its answers once it is done'
                  : 'It trains on its own; judging answers at TRAIN afterwards makes it better'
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
                  : 'Hands ×2, legs ×1.4 — no jitters, you have built up a tolerance'
              }}</span>
            </div>
          }
        </div>

        <div class="toasts">
          @for (t of toasts(); track t.id) {
            <div class="toast" [class]="'toast ' + t.tone">{{ t.text }}</div>
          }
        </div>

        @if (game.card; as card) {
          <div class="judge">
            <div class="who you">
              <small>you</small>
              <span>{{ card.prompt }}</span>
            </div>
            <div class="who model">
              <small>{{ game.model.name }}</small>
              <span>{{ card.answer }}</span>
            </div>
            @if (game.nextModel; as next) {
              <button
                class="train"
                [disabled]="game.cash < next.cost"
                (click)="buy(game.buyModel())"
              >
                🧠 Train {{ next.name }} — {{ money(next.cost) }}
              </button>
            }
            <div class="verdict">
              <button class="thumb bad" (click)="judge(false)">
                👎
                @if (pad()) {
                  <kbd>{{ key('down') }}</kbd>
                } @else {
                  <kbd>A</kbd><kbd>←</kbd>
                }
              </button>
              <span
                class="tune"
                title="Fine-tuning from judging: bots and app value, until the next model"
              >
                {{ game.model.name }} fine-tuned {{ tuneText() }}
              </span>
              <span class="streak" [class.hot]="game.streak >= 5">
                @if (game.streak >= 5) {
                  🔥 {{ game.streak }} streak
                } @else if (game.streak > 0) {
                  {{ game.streak }} in a row
                } @else {
                  is this a good answer?
                }
              </span>
              <button class="thumb good" (click)="judge(true)">
                👍
                @if (pad()) {
                  <kbd>{{ key('up') }}</kbd>
                } @else {
                  <kbd>D</kbd><kbd>→</kbd>
                }
              </button>
            </div>
          </div>
        }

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
          @if (shownHint(); as h) {
            <div class="hint">{{ h }}</div>
          }
          @if (game.station && game.station !== 'lab') {
            <button class="mash" (pointerdown)="mash($event)">MASH! <kbd>space</kbd></button>
          } @else if (!game.station && has('apm')) {
            <button class="mash hop for-touch" (pointerdown)="mash($event)">JUMP</button>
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

        @if (has('news')) {
          <div class="ticker reveal-up">
            <span class="badge">NEWS</span>
            @for (n of news(); track n.id) {
              <span class="line">{{ n.text }}</span>
            }
          </div>
        }
      </main>

      <aside class="shop">
        <div class="shop-head">
          <h1 class="logo">Vibe Tycoon <small>an incremental game about the AI era</small></h1>
          <button class="close" (click)="toggleShop()" title="Close shop (Tab)">✕</button>
        </div>

        <section>
          <h2>
            💻 Laptop
            <small
              >{{ laptops[game.laptopTier].name
              }}{{ game.hauling ? ' · carries ' + fmt(game.laptopCap) : '' }}</small
            >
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
                <small class="fx"
                  >{{ game.hauling ? 'Carries ' + fmt(l.cap) + ' builds · ' : '' }}×1.25 your
                  hands</small
                >
              </span>
              <span class="cost">{{ money(l.cost) }}</span>
            </button>
          } @else {
            <div class="card"><small>The best laptop money can buy. It is mostly fans.</small></div>
          }
        </section>

        @if (has('network')) {
          <section>
            <h2>📶 Network <small>moves builds between stations by itself</small></h2>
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
                <span class="cost">{{ money(w.cost) }}</span>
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
                <span class="cost">{{ money(b.cost) }}</span>
              </button>
            }
            @if (!game.hauling) {
              <div class="card">
                <small
                  >Everything moves itself. Your laptop is now a very expensive dashboard.</small
                >
              </div>
            }
          </section>
        }

        @if (has('hq')) {
          <section>
            <h2>
              🏢 HQ <small>{{ venues[game.venue].emoji }} {{ venues[game.venue].name }}</small>
            </h2>
            @if (game.nextVenue; as v) {
              <button
                class="item big"
                [class.afford]="game.cash >= v.cost"
                [class.sure]="confirmMove()"
                [disabled]="game.cash < v.cost"
                (click)="moveOut()"
              >
                <span class="emoji">{{ v.emoji }}</span>
                <span class="body">
                  <b>{{ confirmMove() ? 'Sure? Click again to move' : 'Move to ' + v.name }}</b>
                  <small>{{ v.tagline }}</small>
                  <small class="fx"
                    >Your bots and your piles stay behind. New hires: ×{{ v.botSpeed }} faster, ×{{
                      v.botCost
                    }}
                    pricier · room for {{ room(v.botCap) }} of each</small
                  >
                </span>
                <span class="cost">{{ money(v.cost) }}</span>
              </button>
            } @else {
              <div class="card"><small>There is nowhere higher to go. Literally.</small></div>
            }
          </section>
        }

        @if (has('model')) {
          <section>
            <h2>🧠 Model</h2>
            <div class="card current">
              <b>{{ game.model.name }}</b>
              <small>{{ game.model.tagline }}</small>
              <small class="fx">
                Fine-tuned {{ tuneText() }} from judging at TRAIN (resets with a new model)
              </small>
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
                  game.training !== null ? 'training…' : money(next.cost)
                }}</span>
              </button>
            } @else {
              <div class="card">
                <small>This is as smart as it gets. It is a little scary.</small>
              </div>
            }
          </section>
        }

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
                    {{ money(game.producerCost(p.id, amount(p.id))) }}
                  }
                </span>
              </button>
            } @else if (firstLocked() === p.id) {
              <div class="item locked">
                <span class="emoji">🔒</span>
                <span class="body"
                  ><b>???</b><small>Earn {{ money(p.unlockAt) }} total to unlock.</small></span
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
              <span class="cost">{{ money(u.cost) }}</span>
            </button>
          } @empty {
            <div class="card"><small>Nothing new yet. Go make money.</small></div>
          }
        </section>

        @if (has('body')) {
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
                  <span class="cost">{{ money(lvl.cost) }}</span>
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
        }
        <footer class="for-keys">
          Auto-saves. Tab opens and closes this shop · click the world to look around · WASD walk ·
          1-4 walk to a station · space to mash (or jump).
        </footer>
        <footer class="for-touch">
          Auto-saves. Left thumb walks · right thumb looks · tap the floor or a station to walk
          there.
        </footer>
      </aside>

      @if (showIntro()) {
        <div class="modal title-card">
          <div class="sheet">
            <h1>Vibe Tycoon</h1>
            <p>
              A garage. A hand-me-down laptop. An AI that is mostly autocorrect.<br />
              <b>Build an app, test it, ship it.</b> Then never do it by hand again.
            </p>
            <button class="go" (click)="start()">Start ➜</button>
            @if (vrSupported()) {
              <button class="go ghost" (click)="enterVr()">🥽 Start in VR</button>
            }
            <p class="keys for-touch">
              Left thumb walks · right thumb looks · tap a thing to go there
            </p>
            @if (pad()) {
              <p class="keys">
                Left stick walks · right stick looks · <kbd>{{ key('mash') }}</kbd> works ·
                <kbd>{{ key('shop') }}</kbd> shop
              </p>
            } @else {
              <p class="keys for-keys">
                <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk · mouse looks ·
                <kbd>space</kbd> works · <kbd>Esc</kbd> frees the cursor
              </p>
            }
          </div>
        </div>
      }

      @if (quitScreen()) {
        <div class="modal">
          <div class="sheet quit-screen">
            <h1>Logged off</h1>
            <p>
              Your game is saved. You can close this tab now; the bots keep working while you are
              away.
            </p>
            <button class="go" (click)="resume()">Keep playing ➜</button>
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
                  <b>{{ st[1] }}</b><small>{{ st[0] }}</small>
                </div>
              }
            </div>
            <button class="go" (click)="showComplete.set(false)">Flex later</button>
            <button class="go ghost" (click)="showComplete.set(false); openTrophies()">
              Admire the case
            </button>
          </div>
        </div>
      }

      @if (showSettings()) {
        <div class="modal" (click)="showSettings.set(false); rebinding.set(null)">
          <div class="sheet settings" (click)="$event.stopPropagation()">
            <h1>⚙️ Settings</h1>
            <h3>Currency <small>cosmetic: the numbers stay the same</small></h3>
            <div class="seg">
              @for (c of currencies; track c) {
                <button [class.on]="currency() === c" (click)="pickCurrency(c)">{{ c }}</button>
              }
            </div>
            <h3>Sound effects</h3>
            <div class="slider">
              <button
                class="mute"
                (click)="toggleMuted('sfx')"
                [title]="sfxMuted() ? 'Unmute' : 'Mute'"
              >
                {{ sfxMuted() ? '🔇' : '🔊' }}
              </button>
              <input
                type="range"
                min="0"
                max="100"
                [value]="sfxVol()"
                (input)="setVol('sfx', $event)"
              />
              <b>{{ sfxMuted() ? 'muted' : sfxVol() + '%' }}</b>
            </div>
            <h3>Music</h3>
            <div class="slider">
              <button
                class="mute"
                (click)="toggleMuted('music')"
                [title]="musicMuted() ? 'Unmute' : 'Mute'"
              >
                {{ musicMuted() ? '🔇' : '🎵' }}
              </button>
              <input
                type="range"
                min="0"
                max="100"
                [value]="musicVol()"
                (input)="setVol('music', $event)"
              />
              <b>{{ musicMuted() ? 'muted' : musicVol() + '%' }}</b>
            </div>
            <div class="seg small">
              <button [class.on]="musicMode() === 'synth'" (click)="pickMusic('synth')">
                Synth <small>made up live, reacts to your office</small>
              </button>
              <button [class.on]="musicMode() === 'track'" (click)="pickMusic('track')">
                Track <small>the ambient recording</small>
              </button>
            </div>
            <h3>Look speed <small>mouse-look and thumb-look</small></h3>
            <div class="slider">
              <span class="mute">👀</span>
              <input
                type="range"
                min="25"
                max="250"
                step="5"
                [value]="lookSpeed()"
                (input)="setLookSpeed($event)"
              />
              <b>{{ lookSpeed() }}%</b>
            </div>
            <div class="seg small">
              <button [class.on]="invertY()" (click)="toggle(invertY)">
                Invert look <small>push up to look down</small>
              </button>
              <button [class.on]="calm()" (click)="toggle(calm)">
                Steady camera <small>no head bob, shake or speed zoom</small>
              </button>
            </div>
            <h3>
              Graphics <small>each one costs a little speed</small>
              <button class="link" (click)="allGfx(true)">all on</button>
              <button class="link" (click)="allGfx(false)">all off</button>
            </h3>
            <div class="seg small gfx">
              @for (o of gfxOptions; track o.id) {
                <button [class.on]="gfx()[o.id]" (click)="toggleGfx(o.id)">
                  {{ o.name }}
                  <small>{{ shed().includes(o.id) ? '⏸ paused to keep up' : o.hint }}</small>
                </button>
              }
            </div>
            <div class="seg small">
              @for (o of sharpnessOptions; track o.id) {
                <button [class.on]="sharpness() === o.id" (click)="pickSharpness(o.id)">
                  {{ o.name }}
                  <small>{{
                    blurrier() && sharpness() === o.id ? '⏸ lowered to keep up' : o.hint
                  }}</small>
                </button>
              }
            </div>
            <div class="seg small">
              <button [class.on]="gfxAuto()" (click)="toggle(gfxAuto)">
                Auto <small>pauses the costly ones if the game runs slow</small>
              </button>
              <button [class.on]="showFps()" (click)="toggle(showFps)">
                FPS counter <small>frames per second, in the corner</small>
              </button>
            </div>
            <h3>
              VR headset
              <small>{{
                vrSupported() ? 'Meta Quest and friends' : 'none found in this browser'
              }}</small>
            </h3>
            @if (vrSupported()) {
              <button class="go" (click)="enterVr()">🥽 Enter VR</button>
              <div class="binds pad-map">
                <span>Walk</span><span>left stick, toward where you look</span> <span>Turn</span
                ><span>right stick (or your actual neck)</span>
                <span>Walk to a station or a spot · press a button</span
                ><span>point at it, pull a trigger</span> <span>Work harder · jump</span
                ><span><kbd>A</kbd> <kbd>X</kbd> or a trigger</span> <span>Shop</span
                ><span><kbd>B</kbd> or <kbd>Y</kbd> · right stick scrolls</span>
                <span>Judge 👎 👍</span><span>right stick left · right</span> <span>Leave VR</span
                ><span>hold both grips</span>
              </div>
            } @else {
              <small
                >Open the game in a headset's own browser (on a Meta Quest: the Browser app) and an
                Enter VR button turns up here and in the top bar.</small
              >
            }
            @if (padName(); as name) {
              <h3>
                Controller <small>{{ name }}</small>
              </h3>
              <div class="binds pad-map">
                <span>Walk · look</span><span>left stick · right stick</span>
                <span>Work harder · jump</span><kbd>{{ key('mash') }}</kbd>
                <span>Next station along · judge 👎 👍</span
                ><span
                  ><kbd>{{ key('down') }}</kbd> <kbd>{{ key('up') }}</kbd> or d-pad</span
                >
                <span>Walk to what you are looking at</span><kbd>{{ key('go') }}</kbd>
                <span>Shop</span><kbd>{{ key('shop') }}</kbd> <span>Trophy case</span
                ><kbd>{{ key('trophies') }}</kbd> <span>Settings</span
                ><kbd>{{ key('settings') }}</kbd> <span>In menus</span
                ><span
                  >stick or d-pad moves · <kbd>{{ key('mash') }}</kbd> picks ·
                  <kbd>{{ key('back') }}</kbd> closes</span
                >
              </div>
            }
            @if (!mobile) {
              <h3>
                Keys <small>click one, then press the key you want</small>
                <button class="link" (click)="resetBinds()">reset</button>
              </h3>
              <div class="binds">
                @for (k of bindNames; track k) {
                  <span>{{ bindLabels[k] }}</span>
                  <button
                    class="key"
                    [class.listening]="rebinding() === k"
                    (click)="rebinding.set(k)"
                  >
                    {{ rebinding() === k ? 'press a key…' : keyName(binds()[k]) }}
                  </button>
                }
              </div>
              <small
                >Esc, the arrow keys and 1-4 always work. Clicking the world grabs the mouse; away
                from a station, the mash key jumps.</small
              >
            }
            <br />
            <small class="perf"
              >Vibe Tycoon v{{ version }} · played {{ fmtTime(game.time) }} · {{ perf() }}</small
            >
            <h3>Start over <small>wipes the save, trophies and all</small></h3>
            <button class="go ghost" (click)="reset()">
              {{ confirmReset() ? 'Really? Wipe it ↺' : 'New game ↺' }}
            </button>
            <br />
            <button class="go" (click)="showSettings.set(false)">Done</button>
            <br />
            @if (canQuit) {
              <button class="go ghost quit" (click)="quit()">Quit game ⏻</button>
            }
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

      @if (credit() !== null) {
        <div class="credits">
          @for (c of [credit()!]; track c) {
            <div class="credit">
              @if (c < 0) {
                <small>the next morning, somewhere far away</small>
                <h2>The Last App</h2>
                <b>roll credits</b>
              } @else if (c < creditRoles.length) {
                <small>{{ creditRoles[c] }}</small>
                <h2>Stephen Fluin</h2>
              } @else {
                <small>and</small>
                <h2>every single bot</h2>
                <b>thank you for vibing</b>
              }
            </div>
          }
          <button class="go skip" (click)="finishCredits()">Skip ⏭</button>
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
                  <b>{{ st[1] }}</b><small>{{ st[0] }}</small>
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
  /** -1: title card; 0..n: a role; null: not rolling */
  protected readonly credit = signal<number | null>(null);
  protected readonly creditRoles = CREDITS;
  private creditTimer?: ReturnType<typeof setInterval>;
  protected readonly showComplete = signal(false);
  protected readonly showTrophies = signal(false);
  protected readonly confirmReset = signal(false);
  private readonly music = new Music();
  protected readonly showSettings = signal(false);
  protected readonly currency = signal('$');
  protected readonly sfxVol = signal(70);
  protected readonly sfxMuted = signal(false);
  protected readonly musicVol = signal(35);
  protected readonly musicMuted = signal(false);
  protected readonly musicMode = signal<MusicMode>('synth');
  /** how fast the view turns under the mouse or a thumb, as a percentage of the default */
  protected readonly lookSpeed = signal(100);
  protected readonly invertY = signal(false);
  /** the last thing touched was a controller: the HUD names its buttons instead of keys */
  protected readonly pad = signal(false);
  /** the controller plugged in, if any, for the settings screen */
  protected readonly padName = signal('');
  /** no head bob, caffeine shake or speed-stretched lens, for anyone first-person games make queasy */
  protected readonly calm = signal(false);
  /** this browser has a headset to offer (asked once, at boot) */
  protected readonly vrSupported = signal(false);
  /** the rendering extras, one switch each; phones start with the expensive ones off */
  protected readonly gfx = signal<Gfx>(gfxDefaults(platform.mobile));
  protected readonly gfxOptions = GFX_OPTIONS;
  /** let the world pause the expensive switches when the frame rate stays low */
  protected readonly gfxAuto = signal(true);
  /** the switches the world has paused for speed (they stay "on" in Settings) */
  protected readonly shed = signal<GfxId[]>([]);
  protected readonly showFps = signal(false);
  /** how many device pixels to draw per CSS pixel at most; a phone starts in the middle */
  protected readonly sharpness = signal<Sharpness>(platform.mobile ? 'balanced' : 'sharp');
  protected readonly sharpnessOptions = SHARPNESS;
  /** the world has lowered the sharpness by itself to keep the frame rate up */
  protected readonly blurrier = signal(false);
  /** moving day leaves every bot behind, so the button asks twice */
  protected readonly confirmMove = signal(false);
  /** phone and tablet apps have no keyboard to explain and no window to close */
  protected readonly canQuit = platform.canQuit;
  protected readonly mobile = platform.mobile;
  protected readonly binds = signal<Binds>({ ...DEFAULT_BINDS });
  /** which action is waiting for a key press in the settings menu */
  protected readonly rebinding = signal<keyof Binds | null>(null);
  protected readonly bindNames = Object.keys(DEFAULT_BINDS) as (keyof Binds)[];
  protected readonly bindLabels = BIND_LABELS;
  protected readonly currencies = ['$', '€', '£', '¥', '₹', '₩', '₿', '🍌'];
  protected readonly money = money;
  protected readonly qty = signal<Qty>(1);

  protected readonly stages = STAGE_UI;
  protected readonly version = VERSION;
  /** the quit screen: shown when the window would not close itself (a browser tab) */
  protected readonly quitScreen = signal(false);
  /** what each station's speed counts */
  protected readonly unitOf: Record<Stage, string> = {
    code: 'built',
    test: 'tested',
    ship: 'shipped',
  };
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
    // while Settings is open or waiting for a key to bind, WASD and friends must not reach the world
    effect(() => {
      const quiet =
        this.rebinding() !== null ||
        this.showIntro() ||
        this.showSettings() ||
        this.showTrophies() ||
        this.showWin() ||
        this.showComplete() ||
        this.quitScreen();
      if (this.world) this.world.suspended = quiet;
    });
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
        onShed: (paused, blurrier) => {
          const last = paused[paused.length - 1];
          const name = GFX_OPTIONS.find((o) => o.id === last)?.name;
          if (blurrier && !this.blurrier()) {
            this.toast('🐢 Running slow: drawing a little less sharply.', 'plain');
          }
          this.blurrier.set(blurrier);
          if (name && paused.length > this.shed().length) {
            this.toast(
              `🐢 Running slow: ${name.toLowerCase()} paused (Settings → Graphics).`,
              'plain',
            );
          }
          this.shed.set(paused);
        },
        onRefresh: () => {
          this.frame.update((n) => n + 1);
          const c = this.game.counts;
          this.music.setScene(c.coder + c.tester + c.drone, this.game.tier);
          // each HQ has its own tune; the credits have theirs
          this.music.setStyle(this.credit() !== null ? CREDITS_TUNE : this.game.venue);
          const input = this.world?.input;
          this.pad.set(!!input?.pad.active);
          this.padName.set(padLabel(input?.pad.name ?? ''));
          this.paceHint(
            input?.pad.active
              ? forPad(this.hint(), this.key('mash'))
              : input?.touch
                ? forThumbs(this.hint())
                : this.hint(),
          );
        },
        // clicking back into the world means "I'm playing": put every panel away
        onLocked: () => this.closeMenus(),
        onMenu: (action) => this.onPadMenu(action),
        // nothing on the page can be seen from inside a headset: every panel goes away
        onVr: (active) => {
          if (!active) return;
          this.closeMenus();
          this.showSettings.set(false);
          this.showTrophies.set(false);
          this.showIntro.set(false);
        },
        vrHint: () => forVr(this.hint()),
        vrShop: () => this.vrShop(),
      },
    );
    this.world.vrSupported.then((ok) => this.vrSupported.set(ok));
    if (away > 5) this.world.fastForward(away);
    // a save that won while the tab was closing never got its parade
    if (this.game.won && !this.game.creditsSeen) setTimeout(() => this.startCredits(), 1500);
    this.world.start();
    this.loadSettings();
    this.music.arm();
    // handy from the devtools console: vibe.game.cash = 1e9, etc.
    (window as unknown as { vibe: unknown }).vibe = {
      game: this.game,
      world: this.world,
      music: this.music,
    };

    this.timers.push(setInterval(this.save, 10_000));
    this.timers.push(setInterval(() => this.nextNews(), 9_000));
    window.addEventListener('pagehide', this.save);
    window.addEventListener('keydown', this.onKey);
    document.addEventListener('visibilitychange', this.save);
    this.stopBack = platform.onBack(() => this.back());
  }
  private stopBack = () => {};

  private readonly onKey = (e: KeyboardEvent) => {
    // the settings menu is waiting for a key to bind
    if (this.rebinding()) {
      e.preventDefault();
      if (e.code !== 'Escape') this.assignBind(this.rebinding()!, e.code);
      this.rebinding.set(null);
      return;
    }
    if (this.showIntro()) {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        this.start();
      }
      return;
    }
    const b = this.binds();
    if (e.code === b.console) {
      e.preventDefault();
      if (!e.repeat) this.toggleConsole();
      return;
    }
    if (this.consoleOpen()) {
      if (e.code === 'Escape') this.toggleConsole();
      // Tab from the console: the shop takes over (opening one menu closes the rest)
      if (e.code === b.shop) {
        e.preventDefault();
        this.toggleShop();
      }
      return;
    }
    if (e.code === b.shop) {
      e.preventDefault();
      if (!e.repeat) this.toggleShop();
    } else if (e.code === b.settings && !e.repeat) {
      if (this.showSettings()) this.showSettings.set(false);
      else this.openSettings();
    } else if (e.code === b.trophies && !e.repeat) {
      if (this.showTrophies()) this.showTrophies.set(false);
      else this.openTrophies();
    } else if (e.code === 'Escape') {
      this.back();
    }
  };

  /** A controller's menu buttons: each opens its menu, or closes it if it is the one open. */
  private onPadMenu(action: PadMenu) {
    if (this.rebinding()) return this.rebinding.set(null);
    if (action === 'back') {
      if (this.showComplete()) this.showComplete.set(false);
      else if (this.shopOpen()) this.toggleShop();
      else this.back();
      return;
    }
    // the title card and the endings want an answer first
    if (this.showIntro() || this.quitScreen()) return;
    if (action === 'shop') this.toggleShop();
    else if (action === 'settings')
      this.showSettings() ? this.showSettings.set(false) : this.openSettings();
    else this.showTrophies() ? this.showTrophies.set(false) : this.openTrophies();
  }

  /** What is printed on the key or controller button that does this, for the HUD's little labels. */
  protected key(action: 'shop' | 'trophies' | 'settings' | 'mash' | 'down' | 'up' | 'go' | 'back') {
    if (this.pad()) {
      const g = this.world!.input.pad.glyphs;
      return {
        shop: g.y,
        trophies: g.select,
        settings: g.start,
        mash: g.a,
        down: g.l,
        up: g.r,
        go: g.x,
        back: g.b,
      }[action];
    }
    const b = this.binds();
    switch (action) {
      case 'shop':
      case 'trophies':
      case 'settings':
      case 'mash':
        return this.keyName(b[action]);
      case 'down':
        return this.keyName(b.left);
      case 'up':
        return this.keyName(b.right);
      default:
        return 'Esc';
    }
  }

  /** Esc, or a phone's back button: close whatever is open, or open Settings if nothing is. */
  private back() {
    if (this.consoleOpen()) this.toggleConsole();
    else if (this.showSettings()) this.showSettings.set(false);
    else if (this.showTrophies()) this.showTrophies.set(false);
    else if (this.showWin()) this.showWin.set(false);
    else if (this.shopOpen() && !this.mouseLook()) this.toggleShop();
    else if (!this.mouseLook() && !this.showIntro() && !this.showWin() && !this.quitScreen())
      this.openSettings();
  }

  ngOnDestroy() {
    this.timers.forEach(clearInterval);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('pagehide', this.save);
    document.removeEventListener('visibilitychange', this.save);
    this.stopBack();
    this.world?.dispose();
  }

  private onEvent(e: GameEvent) {
    switch (e.kind) {
      case 'toast':
        this.toast(e.text, e.tone ?? 'plain');
        break;
      case 'vc':
        this.toast(`💰 ${e.text} +${money(e.amount)}`, 'good');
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
        this.save();
        this.startCredits();
        break;
      case 'alltrophies':
        this.showComplete.set(true);
        this.save();
        break;
    }
  }

  /** The title card's one button: into the garage, with the mouse already looking around. */
  protected start() {
    this.showIntro.set(false);
    if (!this.world?.input.touch && !this.pad()) this.world?.grabMouse();
  }

  /**
   * The screen starts nearly empty and fills in as the game does: a readout appears the first
   * time it has something to say, a shop section when you could nearly afford what is in it.
   * All of it is worked out from the save, so a returning player sees what they had.
   */
  protected has(what: Reveal): boolean {
    const g = this.game;
    switch (what) {
      case 'apm':
      case 'clock':
        return g.apps >= 1;
      case 'model':
        return g.labUnlocked;
      case 'shop':
        return g.lifetime > 0 || g.cash > 0;
      case 'trophies':
        return g.achieved.size > 0;
      case 'news':
        return g.lifetime >= 25;
      case 'bodycam':
      case 'body':
        return g.lifetime >= 5 || IMPLANTS.some((t) => g.implants[t.id] > 0);
      case 'network':
        return g.wifiTier > 0 || g.beltTier > 0 || g.lifetime >= WIFI[1].cost * 0.25;
      case 'hq':
        return g.venue > 0 || g.lifetime >= VENUES[1].cost * 0.25;
    }
  }

  /** what is queued at a station, and what is finished there and waiting to move on */
  protected waitingIn(stage: Stage): number {
    return stage === 'test' ? this.game.inbox : stage === 'ship' ? this.game.dock : 0;
  }
  protected waitingOut(stage: Stage): number {
    return stage === 'code' ? this.game.desk : stage === 'test' ? this.game.outbox : 0;
  }

  /** Moving leaves the bots behind: with any on the payroll, the first click only asks. */
  protected moveOut() {
    const c = this.game.counts;
    if (c.coder + c.tester + c.drone > 0 && !this.confirmMove()) {
      this.confirmMove.set(true);
      setTimeout(() => this.confirmMove.set(false), 4000);
      return;
    }
    this.confirmMove.set(false);
    this.buy(this.game.buyVenue());
  }

  protected toggle(setting: { update(fn: (v: boolean) => boolean): void }) {
    setting.update((v) => !v);
    this.applySettings();
  }

  private toast(text: string, tone: string) {
    this.world?.vrNote(text);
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

  /** the corner counter: refreshed with the HUD, though the number itself changes once a second */
  protected fps(): string {
    this.frame();
    return `${this.world?.perf.fps ?? 0} fps`;
  }

  /** the line at the bottom of Settings: how the renderer is coping */
  protected perf(): string {
    const p = this.world?.perf;
    if (!p || !p.fps) return '';
    return `${p.fps} fps · ${fmt(p.calls)} draw calls · ${fmt(p.triangles)} triangles per frame`;
  }

  protected goTo(id: StationId) {
    this.world?.goTo(id);
  }

  protected judge(good: boolean) {
    this.world?.judge(good);
  }

  protected mash(e: Event) {
    e.preventDefault();
    this.world?.tap();
  }

  protected buy(ok: boolean) {
    if (!ok) this.sfx.nope();
    // keep focus off the shop so mashing space never re-buys the last thing clicked
    // (a controller keeps its place in the list: its A button only means "this one" in a menu)
    if (!this.pad()) (document.activeElement as HTMLElement | null)?.blur();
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

  /** the little number under the carrier icon: how fast builds move on from this station */
  protected linkRate(stage: Stage): string {
    const g = this.game;
    const tier = stage === 'code' ? g.wifiTier : g.beltTier;
    if (tier === 0) return '';
    const rate = stage === 'code' ? g.wifiRate : g.beltRate;
    return isFinite(rate) ? ` ${fmt(rate)}/s` : ' ∞/s';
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

  /** the hint actually on screen: hint() paced so advice shows briefly, once, not forever */
  protected readonly shownHint = signal('');
  private hintKey = '';
  private hintSince = 0;
  private hintVisible = false;
  private readonly hintLastShown = new Map<string, number>();

  /**
   * Advice appears when it changes, stays long enough to read, then goes away; the same advice
   * does not come back for a minute. What you are doing right now (station progress, an
   * incident, the first steps of the tutorial) is status, not advice, and stays up.
   */
  private paceHint(text: string) {
    const now = performance.now();
    // the numbers in a hint change every tick; the advice does not
    const key = text.replace(/[\d.,]+[KMBTQaixSpOcNoDc]*/g, '#');
    const status = !!this.game.station || text.startsWith('👉');
    if (key !== this.hintKey) {
      this.hintKey = key;
      this.hintSince = now;
      const last = this.hintLastShown.get(key) ?? -Infinity;
      this.hintVisible = !!text && (status || now - last > 60_000);
      if (this.hintVisible) this.hintLastShown.set(key, now);
    } else if (this.hintVisible && !status && now - this.hintSince > 9_000) {
      this.hintVisible = false;
    }
    const next = this.hintVisible ? text : '';
    if (next !== this.shownHint()) this.shownHint.set(next);
  }

  /** Fine-tuning so far: a percentage while it is small, a multiplier once it has snowballed. */
  protected tuneText(): string {
    const t = this.game.tuning;
    return t < 1 ? `+${(t * 100).toFixed(1)}%` : `×${fmt(1 + t)}`;
  }

  /**
   * One short line under the view, and usually none. The marker in the world says where to go; this
   * only names the thing in your hands, and stops explaining a key once you have plainly found it.
   */
  protected hint(): string {
    const g = this.game;
    const learning = g.stats.taps < 30 ? ' mash SPACE to go faster' : '';
    if (g.incident && g.station === g.incident.stage) return '🧯 Fixing it… mash SPACE!';
    if (g.card)
      return g.stats.judged < 8
        ? `🧠 Good answer, or bad? Every right call makes ${g.model.name} ${(TUNE_STEP * 100).toFixed(1)}% better, compounding.`
        : '';
    if (g.station === 'bulb') return g.bulbFlickering ? '💡 Swapping the tube… mash SPACE!' : '';
    if (g.station === 'lab')
      return g.training !== null ? '🧠 Training. It takes as long as it takes.' : '';
    const next = g.nextStop;
    const full = g.laptopLoad >= g.laptopCap * 0.999;
    if (g.station === 'code') {
      if (next === 'test' && full) return '💻 Laptop full. Carry it to TEST.';
      return learning && '✨ Building…' + learning;
    }
    if (g.station === 'test') {
      if (next === 'ship') return '💻 Tested. Carry them to SHIP.';
      if (g.inbox > 0.5) return learning && '🧪 Testing…' + learning;
      if (g.apps < 1 && g.outbox < 1) return '🧪 Nothing to test yet. Builds come from BUILD.';
    }
    if (g.station === 'ship') {
      if (g.dock > 0.5 && g.counts.drone === 0) return learning && '🚀 Shipping…' + learning;
      if (g.apps < 1) return '🚀 Nothing to ship yet. Tested builds come from TEST.';
    }
    if (g.station) return '';
    // the first lap of the loop is walked with a hand on the shoulder; after that, the marker will do
    if (next && g.apps < 1)
      return `👉 Walk to ${SIGN[next]}` + (g.stats.meters < 4 ? ' — WASD, or click it' : '');
    if (g.beltJam)
      return `🛤️ Tested builds are piling up at TEST: the ${this.belts[g.beltTier].name} only moves ${fmt(g.beltRate)}/s.`;
    if (g.wifiJam)
      return `📶 Builds are piling up at BUILD: ${this.wifi[g.wifiTier].name} only moves ${fmt(g.wifiRate)}/s.`;
    if (g.wifiTier === 0 && g.desk > g.laptopCap * 3)
      return '📦 More builds than you can carry? The shop sells Wi-Fi.';
    return '';
  }

  /** The numbers on the end-of-game screens. */
  protected finalStats(): [string, string][] {
    const g = this.game;
    return [
      ['apps shipped', fmt(g.apps)],
      ['cash earned', money(g.lifetime)],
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

  /** Close the shop, console, trophy case and settings, without trying to re-grab the mouse. */
  protected closeMenus() {
    this.openMenu(null);
    (document.activeElement as HTMLElement | null)?.blur();
  }

  /**
   * At most one menu is open at a time: making room for `menu` closes the others and lets go of
   * the mouse. `null` closes everything and leaves the mouse alone.
   */
  private openMenu(menu: 'shop' | 'console' | 'trophies' | 'settings' | null) {
    if (menu !== 'shop' && this.shopOpen()) {
      this.shopOpen.set(false);
      this.relock = false;
    }
    if (menu !== 'console' && this.consoleOpen()) {
      this.consoleOpen.set(false);
      if (this.world) this.world.typing = false;
    }
    if (menu !== 'trophies') this.showTrophies.set(false);
    if (menu !== 'settings') {
      this.showSettings.set(false);
      this.rebinding.set(null);
    }
    // a menu needs the cursor; closing them all must not let go (grabbing the mouse does that)
    if (menu) this.world?.releaseMouse();
  }

  /** Roll the credits: the parade in the world, the roles up here, then the win screen. */
  private startCredits() {
    this.closeMenus();
    // the roles are paced to the parade: a long roster means a slower roll, within reason
    const seconds = this.world?.startParade() ?? 30;
    const step = Math.min(3.2, Math.max(1.6, seconds / (CREDITS.length + 2)));
    this.credit.set(-1);
    this.creditTimer = setInterval(() => {
      const next = (this.credit() ?? -1) + 1;
      if (next >= CREDITS.length + 1) this.finishCredits();
      else this.credit.set(next);
    }, step * 1000);
  }

  protected finishCredits() {
    if (this.creditTimer) clearInterval(this.creditTimer);
    this.creditTimer = undefined;
    this.credit.set(null);
    this.world?.stopParade();
    this.game.creditsSeen = true;
    this.save();
    this.showWin.set(true);
  }

  /** The ~ console: a little grey box at the bottom that takes code words. */
  protected toggleConsole() {
    const open = !this.consoleOpen();
    if (open) this.openMenu('console');
    this.consoleOpen.set(open);
    if (this.world) this.world.typing = open;
    if (open) {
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

  /** A click or tap on the world behind the shop closes it, and goes no further. */
  protected dismissShop(e: Event) {
    e.preventDefault();
    e.stopPropagation();
    if (this.shopOpen()) this.toggleShop();
  }

  /** The shop needs the cursor, so opening it lets go of the mouse; closing it grabs it back. */
  protected toggleShop() {
    const open = !this.shopOpen();
    if (open) {
      const relock = this.mouseLook();
      this.openMenu('shop');
      this.relock = relock;
      this.shopOpen.set(true);
    } else {
      this.shopOpen.set(false);
      if (this.relock) {
        this.relock = false;
        this.world?.grabMouse();
      }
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

  // ---------------------------------------------------------------- the headset

  /** Into VR. A headset has no page to show, so the world draws its own HUD and shop in there. */
  protected async enterVr() {
    try {
      await this.world?.enterVr();
    } catch (err) {
      console.warn('[vibe] could not start VR', err);
      this.toast(
        '🥽 The headset would not start. Is it awake, and is VR allowed for this site?',
        'plain',
      );
    }
  }

  /** The shop's shelves, as a plain list: the panel in the headset draws them itself. */
  private vrShop(): VrSection[] {
    const g = this.game;
    const out: VrSection[] = [];
    const item = (
      emoji: string,
      title: string,
      note: string,
      cost: number,
      buy: () => void,
      can = g.cash >= cost,
    ): VrItem => ({ emoji, title, note, cost: money(cost), can, buy });

    const laptop = g.nextLaptop;
    if (laptop) {
      out.push({
        title: `💻 Laptop · ${this.laptops[g.laptopTier].name}`,
        items: [
          item(
            '💻',
            laptop.name,
            (g.hauling ? `Carries ${fmt(laptop.cap)} builds · ` : '') + '×1.25 your hands',
            laptop.cost,
            () => this.buy(g.buyLaptop()),
          ),
        ],
      });
    }

    if (this.has('network')) {
      const items: VrItem[] = [];
      const w = g.nextWifi;
      if (w)
        items.push(
          item('📶', w.name, `BUILD ➜ TEST: ${this.linkText(w.rate)}`, w.cost, () =>
            this.buy(g.buyWifi()),
          ),
        );
      const b = g.nextBelt;
      if (b)
        items.push(
          item('🛤️', b.name, `TEST ➜ SHIP: ${this.linkText(b.rate)}`, b.cost, () =>
            this.buy(g.buyBelt()),
          ),
        );
      out.push({ title: '📶 Network', items });
    }

    const venue = g.nextVenue;
    if (this.has('hq') && venue) {
      out.push({
        title: `🏢 HQ · ${this.venues[g.venue].name}`,
        items: [
          item(
            venue.emoji,
            this.confirmMove() ? 'Sure? Pull again to move' : 'Move to ' + venue.name,
            `Bots stay behind. New hires ×${venue.botSpeed} faster, ×${venue.botCost} pricier.`,
            venue.cost,
            () => this.moveOut(),
          ),
        ],
      });
    }

    const model = g.nextModel;
    if (this.has('model') && model) {
      out.push({
        title: `🧠 Model · ${g.model.name}`,
        items: [
          {
            ...item(
              '🎓',
              'Train ' + model.name,
              `×${model.speed} speed for everyone · ×${model.value} app value`,
              model.cost,
              () => this.buy(g.buyModel()),
              g.training === null && g.cash >= model.cost,
            ),
            ...(g.training !== null ? { cost: 'training…' } : {}),
          },
        ],
      });
    }

    const q = this.qty();
    const bots: VrItem[] = [
      {
        emoji: '🔢',
        title: 'Buying ' + (q === 'max' ? 'as many as you can afford' : '×' + q),
        note: 'Pull to change: ×1, ×10 or MAX.',
        cost: '',
        can: true,
        buy: () => this.qty.set(q === 1 ? 10 : q === 10 ? 'max' : 1),
      },
    ];
    for (const p of this.producers) {
      if (!g.producerUnlocked(p.id)) {
        if (this.firstLocked() === p.id)
          bots.push({
            emoji: '🔒',
            title: '???',
            note: `Earn ${money(p.unlockAt)} total to unlock.`,
            cost: '',
            can: false,
          });
        continue;
      }
      const n = this.amount(p.id);
      const cost = g.producerCost(p.id, n);
      const full = this.full(p.id);
      bots.push({
        ...item(
          p.emoji,
          `${p.name}  ${g.counts[p.id]}/${this.room(g.cap(p.id))}`,
          p.stage
            ? `each ${p.stage}s ${fmt(g.perBot(p.id))}/s`
            : `bots currently ×${g.rackMult.toFixed(2)} speed`,
          cost,
          () => this.buy(g.buyProducer(p.id, n)),
          !full && g.cash >= cost,
        ),
        cost: full ? 'FULL' : (n > 1 ? `×${n} ` : '') + money(cost),
      });
    }
    out.push({ title: '🤖 Bots', items: bots });

    out.push({
      title: `🛠️ Upgrades · ${g.owned.size}/${this.upgradeCount}`,
      items: this.upgrades().map((u) =>
        item(u.emoji, u.name, this.fx(u), u.cost, () => this.buy(g.buyUpgrade(u.id))),
      ),
    });

    if (this.has('body')) {
      const items: VrItem[] = [];
      for (const t of this.implants) {
        const lvl = g.nextImplant(t.id);
        if (lvl)
          items.push(
            item(t.emoji, lvl.name, `${t.title}: ${t.effect}`, lvl.cost, () =>
              this.buy(g.buyImplant(t.id)),
            ),
          );
      }
      out.push({ title: '🦾 Body', items });
    }
    return out;
  }

  // ---------------------------------------------------------------- settings

  private loadSettings() {
    try {
      const d = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
      if (typeof d.currency === 'string') this.currency.set(d.currency);
      if (typeof d.sfxVol === 'number') this.sfxVol.set(d.sfxVol);
      if (typeof d.sfxMuted === 'boolean') this.sfxMuted.set(d.sfxMuted);
      if (typeof d.musicVol === 'number') this.musicVol.set(d.musicVol);
      if (typeof d.musicMuted === 'boolean') this.musicMuted.set(d.musicMuted);
      if (d.musicMode === 'synth' || d.musicMode === 'track') this.musicMode.set(d.musicMode);
      if (typeof d.lookSpeed === 'number')
        this.lookSpeed.set(Math.min(250, Math.max(25, d.lookSpeed)));
      if (typeof d.invertY === 'boolean') this.invertY.set(d.invertY);
      if (typeof d.calm === 'boolean') this.calm.set(d.calm);
      if (d.gfx && typeof d.gfx === 'object') {
        const g = { ...this.gfx() };
        for (const o of GFX_OPTIONS) if (typeof d.gfx[o.id] === 'boolean') g[o.id] = d.gfx[o.id];
        this.gfx.set(g);
      }
      if (typeof d.gfxAuto === 'boolean') this.gfxAuto.set(d.gfxAuto);
      if (typeof d.showFps === 'boolean') this.showFps.set(d.showFps);
      if (SHARPNESS.some((o) => o.id === d.sharpness)) this.sharpness.set(d.sharpness);
      if (d.binds && typeof d.binds === 'object') this.binds.set({ ...DEFAULT_BINDS, ...d.binds });
    } catch {}
    this.applySettings();
  }

  protected applySettings() {
    setCurrency(this.currency());
    this.sfx.setVolume(this.sfxMuted() ? 0 : this.sfxVol() / 100);
    this.music.setMode(this.musicMode());
    this.music.setVolume(this.musicMuted() ? 0 : this.musicVol() / 100);
    if (this.world) {
      this.world.input.binds = this.binds();
      this.world.input.sensitivity = this.lookSpeed() / 100;
      this.world.input.invertY = this.invertY();
      this.world.calm = this.calm();
      this.world.setSharpness(SHARPNESS.find((o) => o.id === this.sharpness())!.max);
      this.world.setGraphics(this.gfx(), this.gfxAuto());
    }
    try {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({
          currency: this.currency(),
          sfxVol: this.sfxVol(),
          sfxMuted: this.sfxMuted(),
          musicVol: this.musicVol(),
          musicMuted: this.musicMuted(),
          musicMode: this.musicMode(),
          lookSpeed: this.lookSpeed(),
          invertY: this.invertY(),
          calm: this.calm(),
          gfx: this.gfx(),
          gfxAuto: this.gfxAuto(),
          showFps: this.showFps(),
          sharpness: this.sharpness(),
          binds: this.binds(),
        }),
      );
    } catch {}
  }

  protected setVol(which: 'sfx' | 'music', e: Event) {
    const v = Number((e.target as HTMLInputElement).value);
    (which === 'sfx' ? this.sfxVol : this.musicVol).set(v);
    (which === 'sfx' ? this.sfxMuted : this.musicMuted).set(false);
    this.applySettings();
    if (which === 'sfx') this.sfx.clack();
  }

  protected pickSharpness(id: Sharpness) {
    this.sharpness.set(id);
    this.applySettings();
  }

  protected toggleGfx(id: GfxId) {
    this.gfx.update((g) => ({ ...g, [id]: !g[id] }));
    this.applySettings();
  }

  protected allGfx(on: boolean) {
    this.gfx.set(on ? gfxDefaults(false) : gfxOff());
    this.applySettings();
  }

  protected setLookSpeed(e: Event) {
    this.lookSpeed.set(Number((e.target as HTMLInputElement).value));
    this.applySettings();
  }

  protected toggleMuted(which: 'sfx' | 'music') {
    (which === 'sfx' ? this.sfxMuted : this.musicMuted).update((m) => !m);
    this.applySettings();
  }

  protected pickMusic(mode: MusicMode) {
    this.musicMode.set(mode);
    this.applySettings();
  }

  protected pickCurrency(c: string) {
    this.currency.set(c);
    this.applySettings();
    this.sfx.buy();
  }

  /** A key may only do one thing: binding it somewhere steals it from wherever it was. */
  protected assignBind(action: keyof Binds, code: string) {
    this.binds.update((b) => {
      const next = { ...b };
      for (const k of this.bindNames) if (next[k] === code) next[k] = '';
      next[action] = code;
      return next;
    });
    this.applySettings();
    this.sfx.buy();
  }

  protected resetBinds() {
    this.binds.set({ ...DEFAULT_BINDS });
    this.applySettings();
  }

  /** "KeyW" becomes "W", "Backquote" becomes "~", and so on. */
  protected keyName(code: string): string {
    if (!code) return 'unbound';
    const nice: Record<string, string> = {
      Backquote: '~',
      Space: 'Space',
      Tab: 'Tab',
      ShiftLeft: 'L Shift',
      ShiftRight: 'R Shift',
      ControlLeft: 'L Ctrl',
      AltLeft: 'L Alt',
      Enter: 'Enter',
      Backspace: 'Backspace',
      CapsLock: 'Caps',
    };
    return nice[code] ?? code.replace(/^Key|^Digit|^Arrow/, '');
  }

  protected openSettings() {
    this.openMenu('settings');
    this.showSettings.set(true);
  }

  protected openTrophies() {
    this.openMenu('trophies');
    this.showTrophies.set(true);
  }

  protected reset() {
    if (!this.confirmReset()) {
      this.confirmReset.set(true);
      setTimeout(() => this.confirmReset.set(false), 3000);
      return;
    }
    this.hardReset();
  }

  /**
   * Quit from the settings menu: save, then close the window. The desktop shells close; a browser
   * tab will not let the page close it, so there the quit screen takes over.
   */
  protected async quit() {
    this.save();
    this.showSettings.set(false);
    this.world?.releaseMouse();
    // still here afterwards: the window stayed open
    if (!(await platform.quit())) this.quitScreen.set(true);
  }

  protected resume() {
    this.quitScreen.set(false);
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
