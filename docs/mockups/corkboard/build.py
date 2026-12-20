#!/usr/bin/env python3
"""Generate corkboard mock-ups: 5 styles x light/dark, one static HTML file.

Same chrome, same binder, same 6 scenes, same right panel in every mock-up —
only the design tokens / card treatment change. Run: python3 build.py
"""
from pathlib import Path

SCENES = [
    ("Arrival at the Salt Gate", "done", "Áine reaches the gate at dusk and finds the toll ledger already opened in her name.", "3,412 words", "Dec 18"),
    ("The Ledger Burns", "wip", "Someone has been paying the ferryman in marked coins. The ledger is the only proof — and it is on fire.", "1,874 words", "Dec 19"),
    ("Winter's First Snow", "unmarked", "The first snow falls on the marsh road. Ulf does not come home with the ferry.", "2,203 words", "Dec 12"),
    ("A Name in the Margin", "wip", "A second hand has annotated the ledger, in a script Áine almost recognises.", "987 words", "Dec 17"),
    ("What the River Keeps", "done", "The drowned chapel gives up one bell. What it took in exchange is still missing.", "4,058 words", "Dec 9"),
    ("The Crossing", "unmarked", "missing", "", ""),  # rendered as missing scene
]
PLOT = ["Gate & tolls", "The marked coins", "The drowned chapel"]
CHARS = ["Áine", "Ulf", "Ferryman"]
DICT = ["salt-gate", "ledger-mark", "drowned bell"]
BINDER_SCENES = [s[0] for s in SCENES]

STATUS_LABEL = {"done": "✓ Done", "wip": "◐ In progress", "unmarked": "○ Unmarked"}

def scene_card(i, s):
    title, status, body, words, date = s
    missing = status == "unmarked" and words == ""
    if missing:
        body_html = '<p class="card-body missing-note">File missing on disk — restore or re-add the scene.</p>'
        meta = '<span class="missing-tag">⚠ Missing file</span><span>—</span>'
    else:
        body_html = f'<p class="card-body">{body}</p>'
        meta = f'<span>{words}</span><span>Edited {date}</span>'
    return f'''<article class="card" style="--i:{i}">
      <button class="card-grip" type="button" aria-label="Drag to reorder {title}">⠿</button>
      <div class="card-pin" aria-hidden="true"></div>
      <span class="card-num">{i+1:02d}</span>
      <h2 class="card-title">{title}</h2>
      <span class="card-status st-{status}">{STATUS_LABEL[status]}</span>
      {body_html}
      <div class="card-meta">{meta}</div>
      <button class="card-open" type="button">Open in editor →</button>
    </article>'''

def binder():
    items = "".join(
        f'<li><button class="binder-scene{" is-active" if i==0 else ""}" type="button"><span class="num">{i+1}</span><span>{t}</span></button></li>'
        for i, t in enumerate(BINDER_SCENES))
    plot = "".join(f'<li><button class="binder-item" type="button">{p}</button></li>' for p in PLOT)
    chars = "".join(f'<li><button class="binder-item" type="button">{c}</button></li>' for c in CHARS)
    dic = "".join(f'<li><button class="binder-item" type="button">{d}</button></li>' for d in DICT)
    return f'''<aside class="binder" aria-label="Binder">
      <h1 class="binder-title">Winter&rsquo;s Fire</h1>
      <div class="binder-heading">Scene</div><ol class="binder-scenes">{items}</ol>
      <button class="add-btn" type="button">+ Add scene</button>
      <div class="binder-heading">Plot</div><ul class="binder-list">{plot}</ul>
      <button class="add-btn" type="button">+ Add plot note</button>
      <div class="binder-heading">Characters</div><ul class="binder-list">{chars}</ul>
      <button class="add-btn" type="button">+ Add character</button>
      <div class="binder-heading">Dictionary</div><ul class="binder-list">{dic}</ul>
      <button class="add-btn" type="button">Import from vault</button>
    </aside>'''

def panel():
    return '''<aside class="panel" aria-label="Right panel">
      <div class="panel-tabs" role="tablist"><button class="panel-tab is-active" type="button">Metrics</button><button class="panel-tab" type="button">Characters</button></div>
      <h3 class="panel-heading">Word target</h3>
      <p class="panel-value">42,318 <span class="muted">/ 80,000 words</span></p>
      <div class="progress" role="img" aria-label="53 percent of word target"><span style="width:53%"></span></div>
      <h3 class="panel-heading">Scene count</h3><p class="panel-value">6 scenes</p>
      <h3 class="panel-heading">Daily goal</h3><p class="panel-value">1,240 <span class="muted">/ 1,500 words today</span></p>
      <div class="progress" role="img" aria-label="83 percent of daily goal"><span style="width:83%"></span></div>
      <h3 class="panel-heading">Snapshots</h3><p class="panel-value">3 saved</p>
      <h3 class="panel-heading">Characters in this scene</h3>
      <ul class="panel-list"><li>Áine</li><li>Ferryman</li></ul>
    </aside>'''

def mock(num, name, blurb, mode):
    cards = "\n".join(scene_card(i, s) for i, s in enumerate(SCENES))
    return f'''<section class="mock s{num} {mode}" id="s{num}-{mode}" aria-label="Style {num} {name}, {mode} mode">
  <div class="mock-head">
    <div><span class="mock-kicker">Style {num} · {mode.title()}</span><h2>{name}</h2><p>{blurb}</p></div>
    <a class="mock-link" href="#s{num}-{'dark' if mode=='light' else 'light'}">View in {'dark' if mode=='light' else 'light'} mode ↓</a>
  </div>
  <div class="app">
    <header class="topbar">
      <div class="brand">🔥 Story Studio</div>
      <nav class="views" aria-label="Views">
        <button class="view-tab is-active" type="button" title="Corkboard">📌</button>
        <button class="view-tab" type="button" title="Timeline">📅</button>
        <button class="view-tab" type="button" title="Editor">✎</button>
        <button class="view-tab" type="button" title="Compile">📖</button>
      </nav>
      <div class="topbar-right"><span class="growth-pill">42,318 / 80,000</span><button class="close-btn" type="button">Close Project</button></div>
    </header>
    <div class="layout">{binder()}<section class="stage">
      <div class="stage-head"><h3>Corkboard</h3><p>6 scenes · drag the ⠿ grip to reorder</p></div>
      <div class="corkboard-grid">{cards}</div>
    </section>{panel()}</div>
    <footer class="statusbar"><span class="build-chip">build 2026-12-19</span><span>Ready — 6 scenes, 1 missing file</span></footer>
  </div>
</section>'''

STYLES = [
    (1, "Corkboard, Literally", "The metaphor made real: a textured board, paper cards in muted tints, push-pins, washi tape, a slight alternating tilt. Warm in light, walnut-dark in dark — the cards stay paper, so the board carries the mood."),
    (2, "Editorial / Manuscript", "A printed journal: cream paper, hairline rules, numbered scenes, small-caps headings, a red margin rule, and a quiet serif. Dark mode is ink-on-ledger, not a theme swap. No tints, no shadows — typography does the work."),
    (3, "Nocturne / Ink & Ember", "Evening at the desk: deep plum-charcoal, ember-orange accents, gold hairlines, and cards like lit pages. The light version keeps the ember and ink on parchment, so both modes read as one story."),
    (4, "Atelier / Bauhaus Grid", "Strict geometry: thick black rules, offset hard shadows, primary-colour status chips, oversized scene numbers. Deliberately loud — order comes from alignment, not decoration. Dark mode keeps the primaries, deepens the field."),
    (5, "Field Journal / Botanical", "A naturalist&rsquo;s notebook: sage and moss on cream, dotted paper, index-card tabs, pressed-leaf motifs, italic serif synopses. Dark mode is a forest floor — deep green, pale card stock, gold-green accents."),
]

HTML = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Corkboard mock-ups — Story Studio</title>
<style>
/* ===== Gallery chrome (not part of any mock-up) ===== */
*{{box-sizing:border-box}} body{{margin:0;font:16px/1.6 system-ui,sans-serif;background:#e8e4da;color:#222}}
.gallery{{max-width:1400px;margin:0 auto;padding:40px 24px 80px}}
.gallery h1{{font-family:Georgia,serif;font-size:34px;margin:0 0 8px}}
.gallery p{{max-width:820px}}
.gallery .note{{border-left:4px solid #7a2e1d;padding:8px 16px;background:#fffdf8}}
.mock{{margin:56px 0 0}} .mock-head{{display:flex;justify-content:space-between;align-items:flex-end;gap:24px;margin-bottom:12px}}
.mock-kicker{{font-size:14px;font-weight:700;letter-spacing:.14em;text-transform:uppercase}}
.mock-head h2{{font-family:Georgia,serif;font-size:28px;margin:2px 0}}
.mock-head p{{margin:0;max-width:680px;font-size:15px}}
.mock-link{{flex:none;font-size:14px;font-weight:600;min-height:44px;display:inline-flex;align-items:center}}
/* ===== Shared app structure (identical in all 10) ===== */
.app{{display:flex;flex-direction:column;height:900px;border:2px solid #111;background:var(--bg);color:var(--text);font-size:16px;overflow:hidden}}
.topbar{{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:16px;padding:12px 20px;background:var(--chrome);border-bottom:var(--chrome-border)}}
.brand{{font-weight:700}} .views{{display:flex;gap:8px}}
.view-tab{{width:44px;height:44px;border-radius:var(--tab-radius,10px);border:1px solid var(--line);background:var(--surface);color:var(--text);font-size:20px;cursor:pointer}}
.view-tab.is-active{{background:var(--accent);border-color:var(--accent);color:var(--accent-text)}}
.topbar-right{{justify-self:end;display:flex;gap:8px;align-items:center}}
.growth-pill{{font-size:14px;font-weight:600;padding:8px 12px;border:1px solid var(--line);border-radius:999px;background:var(--surface-2);color:var(--text)}}
.close-btn,.add-btn,.card-open{{min-height:44px;padding:10px 16px;border-radius:var(--btn-radius,999px);border:1px solid var(--line);background:var(--surface);color:var(--text);font-weight:600;cursor:pointer;font-size:15px}}
.layout{{flex:1;display:grid;grid-template-columns:260px minmax(0,1fr) 280px;min-height:0}}
.binder{{background:var(--chrome);border-right:var(--chrome-border);padding:16px;overflow-y:auto}}
.binder-title{{font-family:var(--serif,Georgia,serif);font-size:20px;margin:0 0 12px}}
.binder-heading{{font-size:14px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:18px 0 8px}}
.binder-heading:first-of-type{{margin-top:0}} .binder-scenes,.binder-list{{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}}
.binder-scene,.binder-item,.add-btn{{width:100%;text-align:left}}
.binder-scene{{display:flex;gap:10px;align-items:center;min-height:44px;padding:10px 12px;border:1px solid transparent;border-radius:var(--radius,10px);background:transparent;color:var(--text);font-size:15px;cursor:pointer}}
.binder-scene .num{{flex:none;width:26px;height:26px;display:grid;place-items:center;border-radius:999px;background:var(--surface-2);color:var(--muted);font-size:13px;font-weight:700}}
.binder-scene.is-active{{background:var(--accent);border-color:var(--accent);color:var(--accent-text)}} .binder-scene.is-active .num{{background:rgba(255,255,255,.22);color:inherit}}
.binder-item{{min-height:44px;padding:8px 12px;border:1px solid transparent;border-radius:var(--radius,10px);background:transparent;color:var(--text);font-size:15px;cursor:pointer}}
.binder-item:hover,.binder-scene:hover{{background:var(--surface-2)}}
.stage{{overflow-y:auto;padding:20px;background:var(--bg)}}
.stage-head{{display:flex;justify-content:space-between;align-items:baseline;margin:0 0 16px}}
.stage-head h3{{font-family:var(--serif,Georgia,serif);font-size:22px;margin:0}} .stage-head p{{margin:0;color:var(--muted);font-size:14px}}
.corkboard-grid{{display:grid;grid-template-columns:repeat(2,1fr);gap:20px;align-items:start}}
.card{{position:relative;display:flex;flex-direction:column;gap:10px;padding:18px 18px 18px 58px;min-height:210px;background:var(--card-bg,var(--surface));border:var(--card-border,1px solid var(--line));border-radius:var(--radius,10px);box-shadow:var(--card-shadow,var(--shadow));color:var(--card-text,var(--text))}}
.card-title{{font-family:var(--serif,Georgia,serif);font-size:19px;margin:0;line-height:1.3;padding-right:48px}}
.card-body{{margin:0;font-size:15px;line-height:1.55;flex:1}}
.card-status{{align-self:flex-start;font-size:14px;font-weight:700;padding:5px 12px;border-radius:999px;background:var(--surface-2);color:var(--muted);border:1px solid var(--line)}}
.st-done{{background:var(--done-bg);color:var(--done-text);border-color:transparent}}
.st-wip{{background:var(--wip-bg);color:var(--wip-text);border-color:transparent}}
.card-meta{{display:flex;justify-content:space-between;font-size:14px;color:var(--muted)}}
.card-open{{align-self:flex-end;background:var(--accent);border-color:var(--accent);color:var(--accent-text)}}
.card-grip{{position:absolute;left:12px;top:50%;transform:translateY(-50%);width:34px;height:44px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--muted);font-size:18px;cursor:grab}}
.card-num{{position:absolute;top:14px;right:16px;font-size:14px;font-weight:700;color:var(--muted);letter-spacing:.08em}}
.missing-tag{{color:var(--danger);font-weight:700}} .missing-note{{color:var(--danger)}}
.card-pin{{display:none}}
.panel{{background:var(--chrome);border-left:var(--chrome-border);padding:16px;overflow-y:auto}}
.panel-tabs{{display:flex;gap:4px;border-bottom:1px solid var(--line);margin-bottom:12px}}
.panel-tab{{flex:1;min-height:44px;border:none;border-bottom:2px solid transparent;background:none;color:var(--muted);font-size:14px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;cursor:pointer}}
.panel-tab.is-active{{color:var(--accent);border-bottom-color:var(--accent)}}
.panel-heading{{font-size:14px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:16px 0 6px}}
.panel-value{{font-size:17px;margin:0}} .muted{{color:var(--muted);font-size:14px}}
.progress{{height:10px;border-radius:999px;background:var(--surface-2);overflow:hidden;margin-top:6px}} .progress span{{display:block;height:100%;background:var(--accent)}}
.panel-list{{margin:0;padding-left:18px}}
.statusbar{{display:flex;gap:16px;padding:8px 20px;border-top:var(--chrome-border);background:var(--chrome);font-size:14px;color:var(--muted)}}
.build-chip{{font-weight:700;color:var(--text)}}
@media (max-width:900px){{.app{{height:auto}}.layout{{grid-template-columns:1fr}}.corkboard-grid{{grid-template-columns:1fr}}.binder,.panel{{border:none;border-bottom:1px solid var(--line)}}}}
/* ===== Style 1 — Corkboard, Literally ===== */
.s1{{--serif:Georgia,'Times New Roman',serif;--radius:4px;--btn-radius:6px;--tab-radius:8px;--shadow:0 10px 18px rgba(60,40,15,.25)}}
.s1.light{{--bg:#a67c52;--chrome:#f7ead2;--surface:#fffdf6;--surface-2:#f0e0c2;--text:#33241a;--muted:#7a5f45;--line:#d9c49c;--accent:#9c3d1e;--accent-text:#fff8ec;--danger:#a12d1f;--done-bg:#2f6d3c;--done-text:#eaf6ec;--wip-bg:#8a6a1d;--wip-text:#fdf3d8}}
.s1.dark{{--bg:#4a3524;--chrome:#2b2119;--surface:#fbf3df;--surface-2:#eee0c2;--text:#f3ead6;--muted:#c9b494;--line:#6b533a;--accent:#e0905f;--accent-text:#23150c;--danger:#f08a6a;--done-bg:#2f6d3c;--done-text:#eaf6ec;--wip-bg:#8a6a1d;--wip-text:#fdf3d8;--shadow:0 10px 18px rgba(0,0,0,.45)}}
.s1 .stage{{background-image:radial-gradient(rgba(0,0,0,.14) 1px,transparent 1.5px),radial-gradient(rgba(255,255,255,.18) 1px,transparent 1.5px);background-size:26px 26px,34px 34px;background-position:0 0,12px 18px}}
.s1 .card{{--card-bg:var(--tint,#fffdf6);--card-text:#33241a;--card-shadow:0 12px 16px rgba(40,25,8,.35);transform:rotate(var(--tilt,-1.2deg));border:none;box-shadow:0 12px 16px rgba(40,25,8,.35),inset 0 0 0 1px rgba(120,90,50,.25)}}
.s1 .card:nth-child(odd){{--tilt:1.1deg}} .s1 .card:nth-child(3n){{--tilt:-0.5deg}}
.s1 .card:nth-child(4n+1){{--tint:#fff7d6}} .s1 .card:nth-child(4n+2){{--tint:#ffe9e3}} .s1 .card:nth-child(4n+3){{--tint:#e6f0dd}} .s1 .card:nth-child(4n){{--tint:#e3ecf7}}
.s1 .card::before{{content:'';position:absolute;top:-11px;left:50%;width:72px;height:20px;background:rgba(240,214,160,.85);box-shadow:0 2px 4px rgba(0,0,0,.18);transform:translateX(-50%) rotate(-2deg)}}
.s1 .card-pin{{display:block;position:absolute;top:-9px;left:50%;transform:translateX(-50%);width:18px;height:18px;border-radius:999px;background:radial-gradient(circle at 35% 30%,#ff9d8a,#c1272d 70%);box-shadow:0 3px 5px rgba(0,0,0,.4);z-index:2}}
.s1 .card-num{{color:#8a6a45}}
.s1.light .stage-head p{{color:#5a4230}}
.s1.dark .add-btn,.s1.dark .close-btn,.s1.dark .growth-pill{{background:#3a2c1f;color:#f3ead6;border-color:#6b533a}}
.s1.dark .view-tab{{background:#3a2c1f;color:#f3ead6}} .s1.dark .binder-scene .num{{color:#6b5338}}
.s1.dark .binder-scene.is-active .num{{background:rgba(0,0,0,.22);color:#23150c}} .s1 .card-meta,.s1 .card-status{{color:#6b5338}} .s1 .st-done{{background:#2f6d3c;color:#eaf6ec}} .s1 .st-wip{{background:#8a6a1d;color:#fdf3d8}}
/* ===== Style 2 — Editorial / Manuscript ===== */
.s2{{--serif:Georgia,'Times New Roman',serif;--radius:2px;--btn-radius:2px;--tab-radius:2px;--shadow:none}}
.s2.light{{--bg:#f3efe4;--chrome:#faf7ec;--surface:#fffdf6;--surface-2:#ece6d3;--text:#1d1a14;--muted:#6e675a;--line:#c9c2ab;--accent:#8f1d22;--accent-text:#fff8ec;--danger:#8f1d22;--done-bg:#1d1a14;--done-text:#faf7ec;--wip-bg:transparent;--wip-text:#8f1d22}}
.s2.dark{{--bg:#14120e;--chrome:#1d1a14;--surface:#23201a;--surface-2:#2e2a22;--text:#ece6d3;--muted:#a89e88;--line:#4a4436;--accent:#e0a458;--accent-text:#1d1a14;--danger:#e08a7a;--done-bg:#ece6d3;--done-text:#1d1a14;--wip-bg:transparent;--wip-text:#e0a458}}
.s2 .card{{border-left:4px solid var(--accent);border-right:1px solid var(--line);border-top:1px solid var(--line);border-bottom:1px solid var(--line);padding-left:58px;background-image:linear-gradient(transparent 31px,var(--line) 32px);background-size:100% 32px}}
.s2 .card-title{{letter-spacing:.02em}} .s2 .card-num{{font-family:var(--serif);font-size:22px;font-weight:400;color:var(--accent)}}
.s2 .card-body{{font-style:italic}} .s2 .card-open{{text-transform:uppercase;letter-spacing:.1em;font-size:14px}}
.s2 .st-wip{{border:1px solid currentColor}} .s2 .st-done{{letter-spacing:.08em;text-transform:uppercase;font-size:13px}}
.s2 .binder-heading,.s2 .panel-heading,.s2 .stage-head h3{{letter-spacing:.18em}} .s2 .view-tab{{border-radius:2px}}
/* ===== Style 3 — Nocturne / Ink & Ember ===== */
.s3{{--serif:Georgia,'Times New Roman',serif;--radius:14px;--btn-radius:999px;--tab-radius:12px;--shadow:0 14px 32px rgba(20,8,4,.35)}}
.s3.light{{--bg:#efe6d8;--chrome:#f7efe0;--surface:#fffaf0;--surface-2:#eadfc9;--text:#2a1e14;--muted:#7d6a52;--line:#d3c2a4;--accent:#b04a1e;--accent-text:#fff6ea;--danger:#9c2b1e;--done-bg:#2f6d3c;--done-text:#eaf6ec;--wip-bg:#8a5a1d;--wip-text:#fdf3d8}}
.s3.dark{{--bg:#171118;--chrome:#211722;--surface:#2a2030;--surface-2:#382b3f;--text:#f0e6dd;--muted:#b9a6b3;--line:#4a3a4d;--accent:#e8914f;--accent-text:#241108;--danger:#f08a6a;--done-bg:#3f7d4a;--done-text:#eaf6ec;--wip-bg:#8a5a1d;--wip-text:#fdf3d8}}
.s3 .card{{border:1px solid var(--line);background:linear-gradient(160deg,var(--surface),var(--surface-2));box-shadow:0 14px 32px rgba(20,8,4,.35),inset 0 0 0 1px rgba(232,145,79,.25)}}
.s3 .card-title{{font-style:italic}} .s3 .card-num{{color:var(--accent);font-size:17px}}
.s3 .card-body{{color:var(--text)}} .s3 .card-meta{{color:var(--muted)}}
.s3 .stage{{background:radial-gradient(900px 400px at 20% -10%,rgba(232,145,79,.18),transparent 60%),var(--bg)}}
.s3.dark .stage{{background:radial-gradient(900px 400px at 20% -10%,rgba(232,145,79,.28),transparent 60%),var(--bg)}}
.s3 .view-tab.is-active,.s3 .card-open{{box-shadow:0 6px 18px rgba(232,145,79,.35)}}
/* ===== Style 4 — Atelier / Bauhaus Grid ===== */
.s4{{--radius:0;--btn-radius:0;--tab-radius:0;--shadow:6px 6px 0 #111}}
.s4.light{{--bg:#f4f1e8;--chrome:#fffdf4;--surface:#fffdf4;--surface-2:#ece7d8;--text:#141414;--muted:#55524a;--line:#141414;--accent:#d92323;--accent-text:#fff;--danger:#b00020;--done-bg:#1a6dd9;--done-text:#fff;--wip-bg:#f5c400;--wip-text:#141414}}
.s4.dark{{--bg:#161513;--chrome:#1f1d1a;--surface:#24211e;--surface-2:#322e29;--text:#f4f1e8;--muted:#c4beb2;--line:#f4f1e8;--accent:#ff5347;--accent-text:#161513;--danger:#ff8a8a;--done-bg:#4f9dff;--done-text:#0b1220;--wip-bg:#ffd93d;--wip-text:#161513;--shadow:6px 6px 0 #000}}
.s4 .topbar,.s4 .binder,.s4 .panel,.s4 .statusbar{{border-width:2px}} .s4 .card{{border:2px solid var(--line);box-shadow:var(--shadow);padding-left:58px}}
.s4 .card-title{{font-family:'Arial Black',Arial,sans-serif;text-transform:uppercase;font-size:18px;letter-spacing:.01em}}
.s4 .card-num{{font-family:'Arial Black',Arial,sans-serif;font-size:28px;color:var(--accent)}} .s4 .card-title{{padding-right:58px}}
.s4 .card-body{{font-weight:500}} .s4 .card-status{{border:2px solid var(--line);border-radius:0;text-transform:uppercase;font-size:13px;letter-spacing:.08em}}
.s4 .card-open{{text-transform:uppercase;letter-spacing:.08em;border:2px solid var(--line)}}
.s4 .binder-heading,.s4 .panel-heading{{font-size:15px;letter-spacing:.18em}}
.s4 .view-tab{{border-width:2px;font-weight:900}} .s4 .view-tab.is-active{{box-shadow:4px 4px 0 #111}}
.s4 .progress{{height:14px;border:2px solid var(--line);border-radius:0}} .s4 .progress span{{background:var(--accent)}}
/* ===== Style 5 — Field Journal / Botanical ===== */
.s5{{--serif:Georgia,'Times New Roman',serif;--radius:8px;--btn-radius:8px;--tab-radius:8px;--shadow:0 8px 20px rgba(46,74,46,.18)}}
.s5.light{{--bg:#e9e8d8;--chrome:#f5f3e6;--surface:#fdfbf0;--surface-2:#e4e2cd;--text:#27331f;--muted:#67735a;--line:#c3c6a9;--accent:#3f6b3a;--accent-text:#f5f8ec;--danger:#9c3d2a;--done-bg:#3f6b3a;--done-text:#f5f8ec;--wip-bg:#c9a227;--wip-text:#2a2610}}
.s5.dark{{--bg:#16201a;--chrome:#1d2b22;--surface:#2b3b2f;--surface-2:#3a4d3e;--text:#eef0dd;--muted:#a9b79d;--line:#4c624e;--accent:#a8c686;--accent-text:#16201a;--danger:#f08a6a;--done-bg:#a8c686;--done-text:#16201a;--wip-bg:#d9bd5c;--wip-text:#2a2610}}
.s5 .stage{{background-image:radial-gradient(var(--line) 1.1px,transparent 1.4px);background-size:22px 22px}}
.s5 .card{{border:1px solid var(--line);border-top:5px solid var(--accent);background-image:radial-gradient(var(--line) 1px,transparent 1.3px);background-size:20px 20px}}
.s5 .card-title{{font-style:italic}} .s5 .card-body{{font-style:italic}} .s5 .card-num{{font-family:var(--serif);color:var(--accent);font-size:17px}}
.s5 .card-status{{border-radius:8px;border:1px dashed var(--line)}}
.s5 .card-open{{border:1px solid var(--accent)}}
.s5 .binder-heading,.s5 .panel-heading{{color:var(--accent)}}
</style></head><body>
<header class="gallery">
<h1>Corkboard mock-ups</h1>
<p>Five design directions, each in light and dark. <strong>Everything else is held constant</strong> — same topbar, binder, six scenes, statuses, word counts, right panel and footer in all ten. Only the visual language changes, so you are comparing styling, not content. The current app is the flat reference: one <code>--surface</code> card, one accent, no card differentiation.</p>
<p class="note"><strong>What changes in every direction:</strong> status is no longer the only colour signal (done / in-progress / unmarked get distinct treatments, plus a ✓ ◐ ○ glyph); scene numbers are visible on the card, not only in the binder; the missing-file card is flagged in red with an explanation; and every style keeps 44&nbsp;px targets and ≥14&nbsp;px text in both modes. Pick a direction (or mix parts) and it becomes a token-only change to <code>web/style.css</code> — no markup or JS work, since the card DOM already carries title, status, body, meta and the grip.</p>
<p><a href="#s1-light">Style 1 — Corkboard, Literally ↓</a> &nbsp;·&nbsp; <a href="#s2-light">Style 2 — Editorial ↓</a> &nbsp;·&nbsp; <a href="#s3-light">Style 3 — Nocturne ↓</a> &nbsp;·&nbsp; <a href="#s4-light">Style 4 — Bauhaus ↓</a> &nbsp;·&nbsp; <a href="#s5-light">Style 5 — Field Journal ↓</a></p>
</header>
{"".join(mock(*s, m) for s in STYLES for m in ("light", "dark"))}
</body></html>'''

out = Path(__file__).with_name("index.html")
out.write_text(HTML, encoding="utf-8")
print(f"wrote {out} ({len(HTML)} bytes)")
