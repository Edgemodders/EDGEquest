// The Storyboard's page: draws the model the extension posts (storyboard.ts) and sends back what the modder
// does. Every change is made by the extension, in the story file; the model comes back redrawn.
(function () {
  const vscode = acquireVsCodeApi();
  const app = document.getElementById("app");
  let model;
  // The page's own state, kept while the tab is hidden: the beat shown, the board's pan and zoom, the board
  // pane's height.
  const saved = vscode.getState() || {};
  let selected = saved.selected;
  let view = saved.view; // { x, y, z }; unset: fit the story on first draw
  let paneH = saved.paneH;
  // A block being moved by hand, until the model comes back with its place (the extension keeps the places in
  // the project's .edgequest/<id>.board.json, the owner's choice of 2026-12-26).
  let moved = {};
  // The beat page below the board: hidden by the splitter's button, or in a tab of its own (the owner,
  // 2026-12-26: as REDcode's viewer splitter and its sector tree's To Tab). It starts hidden, and a block's
  // settings button or a double-click opens it. This page is that tab when the body's mode is "page": it
  // draws only the beat page and follows the Storyboard's beat.
  let detailHidden = saved.detailHidden ?? true;
  let inTab = false;
  const pageOnly = document.body.dataset.mode === "page";
  // The header hidden down to one row by its Hide button.
  let headHidden = !!saved.headHidden;
  // REDcode has a sector view tools can draw in (REDcode #35): then each place a beat uses has Show in Sector View.
  let sectorView = false;
  const save = () => vscode.setState({ selected, view, paneH, detailHidden, headHidden });
  const Grid = 16, TitleH = 32, InfoH = 22, PortH = 24;

  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const post = (m) => vscode.postMessage(m);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const StatusWords = { none: "no take", made: "take made", stale: "changed since its take" };
  const ZoomMin = 0.25, ZoomMax = 2.5;

  window.addEventListener("message", (e) => {
    if (e.data.type === "tab") {
      const was = inTab;
      inTab = e.data.open;
      if (inTab && selected) post({ type: "selected", beat: selected }); // the new tab shows this beat
      // The tab closed, by Back to the Storyboard or its own close: the page comes back below the board.
      // Its button is pressed in the tab, which keeps its own state, so the board shows it here.
      if (was && !inTab) { detailHidden = false; save(); }
      if (model) render();
      return;
    }
    if (e.data.type === "select") {
      if (!model) { selected = e.data.beat; save(); return; } // a new tab hears the beat before its story comes
      if (!model.beats[e.data.beat] || e.data.beat === selected) return;
      selected = e.data.beat;
      save();
      render();
      if (!pageOnly) showCard(selected);
      return;
    }
    if (e.data.type !== "model") return;
    model = e.data.model;
    moved = {}; // the places come back in the model
    if (e.data.prefs) headHidden = !!e.data.prefs.headHidden; // the header folded or not, kept by the extension
    if (e.data.prefs) sectorView = !!e.data.prefs.sectorView;
    // The page is read from disk, the extension from its build: a build older than this page sends no ports.
    if (model.board && !model.board.outs) {
      app.innerHTML = `<p class="problems">This Storyboard page is newer than the extension's build: run <code>npm run build</code>, then restart the extension (Developer: Restart Extension Host, or F5 again).</p>`;
      return;
    }
    if (!model.beats[selected]) selected = model.beatNames[0]?.name;
    if (e.data.show && model.beats[e.data.show]) return select(e.data.show, true);
    render();
  });

  function render() {
    const keepY = app.querySelector(".detail")?.scrollTop ?? 0;
    const focus = document.activeElement?.dataset?.field ? `${document.activeElement.dataset.line}|${document.activeElement.dataset.field}` : "";
    if (pageOnly) {
      app.innerHTML = `<header class="tabhead"><div class="kind">Beat page · ${esc(model.title)}</div>
        <button data-act="fromTab" title="Close this tab and show the beat page on the Storyboard again">Back to the Storyboard</button></header>` +
        `<div class="detail">${notices()}${beatPage()}${checklist()}</div>`;
      app.querySelector(".detail").scrollTop = keepY;
      keepFlash();
      if (focus) app.querySelector(`[data-line="${CSS.escape(focus.split("|")[0])}"][data-field="${focus.split("|")[1]}"]`)?.focus();
      return;
    }
    const hidden = detailHidden || inTab;
    document.body.classList.toggle("detail-hidden", hidden);
    const tools = `<div class="detail-tools"><button class="small" data-act="toTab" title="Open the beat page in a tab of its own, which can sit beside or below the Storyboard or go to its own window; the two follow each other's beat. The board then has this whole page">To Tab</button></div>`;
    const toggle = inTab ? "" : `<button class="splitter-toggle" data-act="toggleDetail" title="${hidden ? "Show the beat page" : "Hide the beat page"}" aria-expanded="${!hidden}">${hidden ? "˄" : "˅"}</button>`;
    const tabNote = inTab ? `<span class="intab wide" title="The beat page is in its own tab">Beat page in its tab: <a data-act="toTab">Show it</a> · <a data-act="fromTab">Bring it back here</a></span>`
      : hidden && model.board ? `<span class="intab" title="Double-click a beat, or press its settings button, to open its page.">Double-click a beat, or press its settings button, to open its page.</span>` : "";
    app.innerHTML = header() + boardPane() +
      `<div class="splitter" title="${hidden ? "" : "Drag to resize the board. Double-click to fit it to the story."}">${toggle}${tabNote}</div>` +
      (inTab || hidden ? "" : `<div class="detail">${tools}${notices()}${beatPage()}${checklist()}</div>`);
    const detail = app.querySelector(".detail");
    if (detail) detail.scrollTop = keepY;
    app.style.setProperty("--top", `${app.querySelector("header").offsetHeight}px`);
    sizePane();
    applyView();
    keepFlash();
    if (focus) app.querySelector(`[data-line="${CSS.escape(focus.split("|")[0])}"][data-field="${focus.split("|")[1]}"]`)?.focus();
  }

  /** The header, or with Hide one row: "Storyboard → <quest>" and Show (the owner, 2026-12-26). */
  function header() {
    if (headHidden) return `<header class="slim"><div class="kind">Storyboard → <span class="slimtitle">${esc(model.title)}</span></div>
      <button class="small" data-act="toggleHead" title="Show the header again: the quest's id and description, and its buttons (+ Beat, Make, Made files, Layout, Open YAML)">Show</button></header>`;
    return `<header>
      <button class="small headtoggle" data-act="toggleHead" title="Hide the header down to one row, for more room for the board">Hide</button>
      <div class="kind">${model.happening ? "Happening" : "Storyboard"}</div>
      <h1>${esc(model.title)}</h1>
      <div class="muted">${model.id ? `<code>${esc(model.id)}</code>` : ""}${model.description ? ` · ${esc(model.description)}` : ""}</div>
      ${happeningRow()}
      <div class="actions"><button class="primary main" data-act="addBeat">+ Beat</button><button data-act="make" title="Make the quest's game files from this story (saving makes them too)">Make</button><button data-act="made" title="The game files made from this story, in plain words">Made files</button><button data-act="refresh" title="Lay the board out afresh and fit it in view, reading the story and its voice takes again">Layout</button><button data-yaml="0">Open YAML</button></div>
    </header>`;
  }

  /** A happening's stage, when it appears and how often (H1): each field saves when it changes. */
  function happeningRow() {
    const h = model.happening;
    if (!h) return "";
    const text = (field, value, size, hint, tip) => `<input type="text" data-hp="${field}" value="${esc(value)}" size="${size}" placeholder="${esc(hint)}" title="${esc(tip)}">`;
    const opt = (v, words, now) => `<option value="${v}"${v === now ? " selected" : ""}>${words}</option>`;
    const every = h.repeat === "once" ? "" : h.repeat || "24";
    return `<div class="happening">
      <label>Stage ${text("area", h.area, 26, "#<trigger area>", "Where it happens: a game trigger area by its NodeRef. Its beats play when V comes into it, and it appears only while V is out of it.")}</label>
      <label>near ${text("near", h.near, 18, "anywhere", "Another game trigger area V must be in for it to be considered. Empty: anywhere.")}</label>
      <label>time <select data-hp="time" title="day is 06:02 to 22:00, night 22:01 to 06:01, as the game's city scenes use">${opt("", "any", h.time)}${opt("day", "day", h.time)}${opt("night", "night", h.time)}</select></label>
      <label>after ${text("after", h.after, 14, "no fact", "A fact that must be set first: its own (prefixed), or game:<fact> for one of the game's.")}</label>
      <label>until ${text("until", h.until, 14, "no fact", "A fact that stops it for good once set.")}</label>
      <label>chance <input type="number" data-hp="chance" min="1" max="100" value="${esc(h.chance)}" placeholder="always" title="In a hundred, drawn each time V arrives. Empty: every time."> in 100</label>
      <label title="Waits for its start fact, ${esc(model.id)}_start, which a quest or a REDnode package sets; each call brings it once"><input type="checkbox" data-hp="called"${h.called ? " checked" : ""}> called</label>
      <label>repeat <select data-hp="repeat-kind">${opt("every", "every", h.repeat === "once" ? "once" : "every")}${opt("once", "once", h.repeat === "once" ? "once" : "every")}</select>
        <input type="number" data-hp="every" min="1" value="${esc(every)}" title="Game hours after its beats, once V has left, before it may come again"${h.repeat === "once" ? " disabled" : ""}> game hours</label>
    </div>`;
  }

  function notices() {
    const problems = model.problems.length
      ? `<div class="problems"><b>${plural(model.problems.length, "problem")} in the story file.</b> The board comes back once they are fixed in the YAML.<ul>${model.problems.map((p) => `<li>${p.line ? `<a data-yaml="${p.line}">line ${p.line}</a>, ` : ""}${esc(p.at)}: ${esc(p.message)}</li>`).join("")}</ul></div>`
      : "";
    const steps = model.usesSteps ? `<div class="banner">This story lists <code>steps:</code> from before beats. It still works; convert it to beats to edit it here. <button data-act="convert" class="small">Convert to beats</button></div>` : "";
    return steps + problems;
  }

  function boardPane() {
    const zoom = `<div class="zoom">
      <button data-zoom="in" title="Zoom in (mouse wheel)">+</button><button data-zoom="out" title="Zoom out (mouse wheel)">−</button>
      <button data-zoom="fit" title="Fit the whole story">Fit</button><button data-zoom="one" title="Actual size">1:1</button></div>`;
    return `<div class="pane"><div class="viewport">${model.board ? board() : '<p class="muted empty">The board comes back once the story file\'s problems are fixed.</p>'}</div>${model.board ? zoom : ""}</div>`;
  }

  // ---- pan, zoom and the board pane's height ---------------------------------------------------------

  const viewport = () => app.querySelector(".viewport");
  const clampH = (h) => clamp(h, 120, Math.max(140, window.innerHeight - 150));

  function sizePane() {
    const pane = app.querySelector(".pane");
    if (!pane) return;
    // The beat page hidden or in its tab: the board takes the whole page.
    if (detailHidden || inTab) { pane.style.height = ""; return; }
    if (paneH === undefined) paneH = clampH(Math.min(model.board?.height ?? 160, window.innerHeight * 0.5));
    pane.style.height = `${clampH(paneH)}px`;
  }

  /** Every block's box, moved ones where they were left. */
  function bounds() {
    const b = model.board, boxes = b.cards.map((c) => ({ ...posOf(c.beat), h: b.heights[c.beat] }));
    const left = Math.min(...boxes.map((p) => p.x)) - 32, top = Math.min(...boxes.map((p) => p.y)) - 40;
    return { left, top, w: Math.max(...boxes.map((p) => p.x + b.cardW)) + 32 - left, h: Math.max(...boxes.map((p) => p.y + p.h)) + 32 - top };
  }

  /** The board's part of the page. */
  function visible() {
    const vp = viewport();
    return { w: vp.clientWidth, h: vp.clientHeight };
  }

  function fitView() {
    const r = bounds(), { w, h } = visible();
    const z = clamp(Math.min(1, (w - 24) / r.w, (h - 24) / r.h), ZoomMin, ZoomMax);
    return { z, x: (w - r.w * z) / 2 - r.left * z, y: Math.max(0, (h - r.h * z) / 2) - r.top * z };
  }

  function applyView() {
    const board = app.querySelector(".board");
    if (!board) return;
    if (!view) view = fitView();
    board.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
    // The graph paper moves and scales with the board, as EDGEfactory's does; small squares go when far out.
    const vp = viewport();
    vp.style.setProperty("--x", `${view.x}px`);
    vp.style.setProperty("--y", `${view.y}px`);
    vp.style.setProperty("--grid", `${Grid * view.z}px`);
    vp.classList.toggle("far", view.z < 0.5);
  }

  /** Zooms by a factor, keeping the board's point under (mx, my) where it is. */
  function zoomAt(factor, mx, my) {
    const z = clamp(view.z * factor, ZoomMin, ZoomMax);
    view = { z, x: mx - ((mx - view.x) * z) / view.z, y: my - ((my - view.y) * z) / view.z };
    applyView();
    save();
  }

  /** Brings a card into view when it is outside it. */
  function showCard(name) {
    const p = model.board?.pos[name] && posOf(name), vp = viewport();
    if (!p || !vp || !view) return;
    const W = model.board.cardW, H = model.board.heights[name];
    const left = view.x + p.x * view.z, top = view.y + p.y * view.z, area = visible();
    if (left >= 0 && top >= 0 && left + W * view.z <= area.w && top + H * view.z <= area.h) return;
    view = { ...view, x: area.w / 2 - (p.x + W / 2) * view.z, y: area.h / 2 - (p.y + H / 2) * view.z };
    applyView();
    save();
  }

  app.addEventListener("wheel", (e) => {
    const vp = e.target.closest(".viewport");
    if (!vp || !model.board) return;
    e.preventDefault();
    const r = vp.getBoundingClientRect();
    zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  // Left-drag on the paper pans the board; on a block's title bar it moves the block (snapped to the grid);
  // from a port on a block's right edge it draws a wire, dropped on another block to send that way out there,
  // or on the paper to take the wire out. A press that does not move is still a click.
  let drag, split, swallowClick = false;
  const toBoard = (e) => { const r = viewport().getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.z, y: (e.clientY - r.top - view.y) / view.z }; };
  app.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (e.target.closest(".splitter") && (e.target.closest("button,a") || detailHidden || inTab)) return; // its button and links are clicks
    if (e.target.closest(".splitter")) {
      split = { y: e.clientY, h: clampH(paneH), el: e.target.closest(".splitter") };
      split.el.setPointerCapture(e.pointerId);
      split.el.classList.add("dragging");
      e.preventDefault();
      return;
    }
    const vp = e.target.closest(".viewport");
    if (!vp || !model.board) return;
    const port = e.target.closest(".out"), bar = e.target.closest(".card > header");
    if (port) {
      const beat = port.closest(".card").dataset.beat, out = model.board.outs[beat][Number(port.dataset.out)];
      drag = { kind: "wire", beat, out, index: Number(port.dataset.out), x: e.clientX, y: e.clientY, moved: false, vp, id: e.pointerId };
      e.preventDefault();
    } else if (bar && !e.target.closest("button")) {
      const beat = bar.parentElement.dataset.beat, p = posOf(beat);
      drag = { kind: "block", beat, x: e.clientX, y: e.clientY, px: p.x, py: p.y, moved: false, vp, id: e.pointerId };
    } else drag = { kind: "pan", x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false, vp, id: e.pointerId };
  });
  app.addEventListener("pointermove", (e) => {
    if (split) {
      paneH = clampH(split.h + e.clientY - split.y);
      sizePane();
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) { drag.moved = true; drag.vp.setPointerCapture(drag.id); drag.vp.classList.add(drag.kind === "pan" ? "panning" : drag.kind === "wire" ? "wiring" : "moving"); }
    if (drag.kind === "pan") {
      view = { ...view, x: drag.vx + dx, y: drag.vy + dy };
      applyView();
    } else if (drag.kind === "block") {
      moved[drag.beat] = { x: snapTo(drag.px + dx / view.z), y: snapTo(drag.py + dy / view.z) };
      const el = app.querySelector(`.card[data-beat="${CSS.escape(drag.beat)}"]`);
      el.style.left = `${moved[drag.beat].x}px`;
      el.style.top = `${moved[drag.beat].y}px`;
      app.querySelector(".board svg.wires").innerHTML = wires();
    } else {
      // The wire follows the pointer; the block under it lights when it can take it.
      const a = portPoint(drag.beat, drag.index), b = toBoard(e);
      app.querySelector(".board path.loose").setAttribute("d", wirePath(a, b));
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest(".card");
      app.querySelectorAll(".card.fit").forEach((c) => c !== over && c.classList.remove("fit"));
      if (over && over.dataset.beat !== drag.beat) over.classList.add("fit");
    }
  });
  const endDrag = (e) => {
    if (split) { split.el.classList.remove("dragging"); split = undefined; save(); }
    if (drag?.moved) {
      drag.vp.classList.remove("panning", "wiring", "moving");
      swallowClick = true;
      if (drag.kind === "wire") {
        const over = e && document.elementFromPoint(e.clientX, e.clientY)?.closest(".card");
        const to = over && over.dataset.beat !== drag.beat ? over.dataset.beat : "";
        app.querySelector(".board path.loose").setAttribute("d", "");
        app.querySelectorAll(".card.fit").forEach((c) => c.classList.remove("fit"));
        // The same edits the beat page's pickers make; nothing changes when the wire is dropped where it was.
        if (to !== (drag.out.to ?? "") && (to || drag.out.to)) {
          if (drag.out.kind === "option") post({ type: "go", option: drag.out.option, beat: to });
          else if (drag.out.kind === "exit") post({ type: "exit", scene: drag.out.scene, exit: drag.out.exit, beat: to });
          else post({ type: "then", beat: drag.beat, then: to || "none" });
        }
      }
      // The extension keeps the place in the project; the model comes back with it.
      if (drag.kind === "block" && moved[drag.beat]) post({ type: "place", beat: drag.beat, ...moved[drag.beat] });
      save();
    }
    drag = undefined;
  };
  app.addEventListener("pointerup", endDrag);
  app.addEventListener("pointercancel", endDrag);
  app.addEventListener("dblclick", (e) => {
    if (!e.target.closest(".splitter") || e.target.closest("button,a") || detailHidden || inTab || !model.board) return;
    paneH = clampH(model.board.height * view.z + 12);
    sizePane();
    save();
  });
  window.addEventListener("resize", () => model && sizePane());

  // ---- the board: blocks on graph paper, wired port to block (the graph study, after EDGEfactory's canvas) --

  const snapTo = (v) => Math.round(v / Grid) * Grid;
  const posOf = (beat) => moved[beat] ?? model.board.pos[beat];
  const cardOf = (beat) => model.board.cards.find((c) => c.beat === beat);
  const hasBadges = (c) => !!(c.ending || c.open || c.unreached);
  /** A way out's port, on the block's right edge; a block takes wires in at its title bar's left. */
  function portPoint(beat, i) {
    const p = posOf(beat);
    return { x: p.x + model.board.cardW, y: p.y + TitleH + InfoH + (hasBadges(cardOf(beat)) ? InfoH : 0) + PortH * i + PortH / 2 };
  }
  const inPoint = (beat) => { const p = posOf(beat); return { x: p.x, y: p.y + TitleH / 2 }; };
  /** EDGEfactory's wire: it leaves to the right and arrives from the left; one that goes back swings wider. */
  function wirePath(a, b) {
    const along = b.x - a.x;
    const pull = along < 0 ? Math.min(280, 90 - along / 4) : Math.max(40, Math.min(160, along / 2 + Math.abs(b.y - a.y) / 8));
    return `M${a.x},${a.y} C${a.x + pull},${a.y} ${b.x - pull},${b.y} ${b.x},${b.y}`;
  }
  function wires() {
    const b = model.board;
    return b.cards.flatMap((c) => b.outs[c.beat].map((o, i) => {
      if (!o.to || !b.pos[o.to]) return "";
      return `<path class="wire ${o.kind}${o.main ? " main" : ""}" d="${wirePath(portPoint(c.beat, i), inPoint(o.to))}"/>`;
    })).join("");
  }
  const gear = `<svg viewBox="0 0 16 16" width="14" height="14"><path d="M2 4h7M13 4h1M2 12h1M7 12h7" stroke="currentColor" stroke-width="1.4" fill="none"/><circle cx="11" cy="4" r="1.8" stroke="currentColor" stroke-width="1.4" fill="none"/><circle cx="5" cy="12" r="1.8" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>`;

  function board() {
    const b = model.board;
    if (!b) return "";
    const W = b.cardW;
    const first = model.beatNames[0]?.name;
    const start = first && b.pos[first] ? `<div class="start-label" style="left:${posOf(first).x}px;top:${posOf(first).y - 22}px">Start</div>` : "";
    const cards = b.cards.map((c) => {
      const p = posOf(c.beat), outs = b.outs[c.beat];
      const cls = ["card", c.beat === selected ? "selected" : "", c.ending ? (c.ending === "failed" ? "ending failed" : "ending") : "", c.unreached ? "unreached" : ""].join(" ");
      const info = [`<code>${esc(c.beat)}</code>`, c.scenes.length ? plural(c.scenes.length, "scene") : "", c.lines ? plural(c.lines, "line") : ""].filter(Boolean).join(" · ");
      const badges = [
        c.ending ? `<span class="badge ${c.ending === "failed" ? "fail" : "ok"}">${c.ending === "failed" ? "✗ quest fails" : "✓ quest succeeds"}</span>` : "",
        c.open ? `<span class="badge todo">${c.open} to do</span>` : "",
        c.unreached ? `<span class="badge">nothing leads here</span>` : "",
      ].filter(Boolean).join("");
      const ports = outs.map((o, i) => {
        const where = o.to ? `goes to ${cardOf(o.to)?.objective ?? o.to}` : o.kind === "then" ? (model.happening ? "the happening ends here" : "the quest stays open here") : "the scene goes on";
        const tip = `${o.kind === "then" ? "Then" : o.kind === "exit" ? "Exit" : "Option"} "${o.label}": ${where}. Drag to another beat to send it there${o.to ? ", or onto the paper to take the wire out" : ""}.`;
        return `<div class="out ${o.kind}${o.to ? " wired" : ""}${o.main ? " main" : ""}" data-out="${i}" title="${esc(tip)}"><span>${esc(o.label)}</span><i></i></div>`;
      }).join("");
      return `<div class="${cls}" data-beat="${esc(c.beat)}" style="left:${p.x}px;top:${p.y}px;width:${W}px;height:${b.heights[c.beat]}px">
        <i class="in" title="Wires come in here"></i><header title="${esc(c.steps.join(", "))}"><span class="title">${esc(c.objective)}</span><button class="icon gear" data-act="details" data-beat="${esc(c.beat)}" title="Open this beat's page">${gear}</button></header>
        <div class="info">${info}</div>${badges ? `<div class="info badges">${badges}</div>` : ""}<div class="outs">${ports}</div></div>`;
    }).join("");
    return `<div class="board" style="width:${b.width}px;height:${b.height}px">
      <svg class="wires" width="1" height="1">${wires()}</svg>${start}${cards}<svg class="live" width="1" height="1"><path class="wire loose" d=""/></svg></div>`;
  }

  function beatPage() {
    const b = model.beats[selected];
    if (!b) return "";
    const card = model.board.cards.find((c) => c.beat === b.name);
    // What follows the beat when no choice says otherwise: the grey arrow on the board.
    const value = card.ending ? (card.ending === "failed" ? "failed" : "done") : !b.next ? "none" : b.next === b.follows ? "follow" : b.next;
    const choices = [
      ...(b.follows ? [["follow", `${model.beats[b.follows]?.objective ?? b.follows} (next in the list)`]] : []),
      ...model.beatNames.filter((n) => n.name !== b.name && n.name !== b.follows).map((n) => [n.name, `${n.objective} (${n.name})`]),
      ...(model.happening ? [["none", "nothing: the happening ends here"]] : [["none", "nothing: the quest stays open"], ["done", "the quest succeeds"], ["failed", "the quest fails"]]),
    ];
    const pick = `<select data-then="${esc(b.name)}" title="What happens after this beat when no choice in it goes elsewhere: the grey arrow on the board">${choices.map(([v, words]) => `<option value="${esc(v)}"${v === value ? " selected" : ""}>${esc(words)}</option>`).join("")}</select>`;
    const go = b.next && !card.ending ? ` <a data-select="${esc(b.next)}" title="Show that beat">→</a>` : "";
    const then = `<span class="then">Then ${pick}${go}${b.next && !card.ending ? `<span class="muted">, unless a choice goes elsewhere.</span>` : ""}</span>`;
    const steps = b.steps.map((s) => `<li class="step-row${s.never ? " never" : ""}"${s.never ? ' title="Never happens: every way out of the scene before it goes on to another beat."' : ""}>
        <span class="grow">${s.sound ? `${s.sound.kind === "music" ? "♫" : "♪"} ${s.sound.kind} ${soundLink(s.sound.kind, s.sound.event, ["beats", b.name, "steps", s.index])}${s.sound.kind === "sound" ? soundOn(s.sound.on, ["beats", b.name, "steps", s.index]) : ""}` : esc(s.words)}</span>${tools({ up: !s.first, down: !s.last, attrs: `data-beat="${esc(b.name)}" data-step="${s.index}"`, act: "step" })}</li>`).join("");
    const scenes = b.scenes.map((s) => {
      if (s.copy) return copied(s);
      const rows = s.rows.map((r) => row(r, s)).join("");
      return `<h3>💬 ${esc(s.name)}${s.call ? ` <span class="muted">phone call with <a data-act="caller" data-scene="${esc(s.name)}" title="Pick someone else to call V; their lines go with them">${esc(s.call)}</a>, rings again after ${s.retry} s when V rejects it</span>` : ""}${s.lines ? `<button class="small" data-act="generate" data-scene="${esc(s.name)}" title="Opens EDGEwave's Voice Lines tab with this scene's ${plural(s.lines, "line")}. Nothing is generated until you press Generate there.">Open Voice Lines</button>` : ""}</h3>${rows}`;
    }).join("");
    return `<section class="beat">
      <h2>${esc(b.objective)}</h2>
      <div class="actions"><button data-act="rename" data-beat="${esc(b.name)}">Rename</button><button data-act="addBeat" data-after="${esc(b.name)}">+ Beat after</button><button data-act="delete" data-beat="${esc(b.name)}">Delete</button></div>
      <p class="facts">Beat <code>${esc(b.name)}</code>${b.marker ? ` · marker at <code>${esc(b.marker)}</code>` : ""}.${where(b)}</p>
      <p class="facts">${then}</p>
      <ol class="steps">${steps}</ol>
      <div class="add"><button class="small" data-act="addStep" data-beat="${esc(b.name)}">+ Step</button></div>
      ${scenes}
    </section>`;
  }

  /** Show in Sector View for each place the beat uses (its marker, where V arrives), when REDcode can draw them. */
  function where(b) {
    if (!sectorView || !b.places?.length) return "";
    return b.places.map((p) => ` <button class="small" data-act="sectorView" data-place="${esc(p)}" title="Opens REDcode's 3D view of the sector at ${esc(p)}: its map marker as a pin and where V arrives as an area, in yellow. Click one there to come back to this beat.">Show ${esc(p)} in Sector View</button>`).join("");
  }

  /** A copied game scene: where it is from, where each way out goes, and what it still has from its old quest. */
  function copied(s) {
    const c = s.copy, file = c.from.slice(c.from.lastIndexOf("\\") + 1);
    const exits = c.exits.map((x) => {
      const picks = [["", x.again ? "rings again after 60 s" : "goes on with this beat"], ...model.beatNames.map((n) => [n.name, `${n.objective} (${n.name})`])];
      return `<div class="line"><span class="grow">Way out <code>${esc(x.name)}</code></span> <select data-exit="${esc(x.name)}" data-scene="${esc(s.name)}" title="Where the quest goes when the scene ends this way">${picks.map(([v, words]) => `<option value="${esc(v)}"${v === (x.beat ?? "") ? " selected" : ""}>${esc(words)}</option>`).join("")}</select></div>`;
    }).join("");
    const left = c.left.map((l) => `<li${l.serious ? ' class="serious"' : ""}>${l.serious ? "⚠ " : ""}${esc(l.text)}</li>`).join("");
    const what = c.read ? `${plural(c.lines, "line")}, ${plural(c.options, "option")}, with ${esc(c.people.join(", ") || "nobody")}. Plays ${esc(c.place ?? "around V")}. The game's own voice and subtitles stay.` : "Make the quest once to see its ways out and what it still has from its old quest.";
    return `<h3>💬 ${esc(s.name)} <span class="muted">copied from <a data-act="openScene" data-path="${esc(c.from)}" title="Read the scene: ${esc(c.from)}">${esc(file)}</a></span></h3>
      <p class="facts">${what}</p>${exits}${left ? `<p class="facts">Still from its old quest:</p><ul class="left">${left}</ul>` : c.read ? '<p class="facts">Nothing of its old quest is left in it.</p>' : ""}`;
  }

  /** A music or sound event's name; clicking it picks another. */
  function soundLink(kind, event, at) {
    return `<a data-act="editSound" data-kind="${kind}" data-event="${esc(event)}" data-at="${esc(JSON.stringify(at))}" title="Pick another ${kind === "music" ? "music cue" : "sound"}"><code>${esc(event)}</code></a>`;
  }

  /** Where a beat's sound plays: V, or a thing in the world by its NodeRef. */
  function soundOn(on, at) {
    const waits = on ? ` <span class="muted">once it has loaded</span>` : "";
    return ` <span class="muted">on</span> <input type="text" class="on" data-on-of="${esc(JSON.stringify(at))}" value="${esc(on ?? "")}" placeholder="V"
      title="Where it plays: V (empty), or a thing in the world by its NodeRef, such as #ma_hey_spr_04_speaker, as RedHotTools shows it. A sound on a thing waits until that thing has loaded, while the beat goes on; it plays when the thing comes, or not at all if it never does.">${waits}`;
  }

  /** ↑ ↓ ✕ for a row; `attrs` say which row, `act` which kind of thing it is. */
  function tools({ up, down, attrs, act }) {
    return `<span class="tools">
      <button class="icon" data-act="${act}-up" ${attrs} title="Move up"${up ? "" : " disabled"}>↑</button>
      <button class="icon" data-act="${act}-down" ${attrs} title="Move down"${down ? "" : " disabled"}>↓</button>
      <button class="icon" data-act="${act}-remove" ${attrs} title="Delete">✕</button></span>`;
  }

  // An option's kinds, as the editor's pickers name them (the story file's lifepath:, check: and pay:).
  const Lifepaths = [["lifepath:corpo", "Corpo only"], ["lifepath:nomad", "Nomad only"], ["lifepath:streetkid", "Street Kid only"]];
  const Checks = [["check:body", "Body check"], ["check:intelligence", "Intelligence check"], ["check:reflexes", "Reflexes check"], ["check:tech", "Technical Ability check"], ["check:cool", "Cool check"]];
  const Difficulties = ["easy", "medium", "hard", "impossible"];

  function row(r, scene) {
    const d = `d${Math.min(r.depth, 6)}`;
    const at = r.list ? `data-list="${esc(JSON.stringify(r.list))}" data-index="${r.index}"` : "";
    if (r.kind === "add") {
      return `<div class="add ${d}"><button class="small" data-act="insert" data-what="line" data-speaker="V" ${at}>+ Line</button>${scene.call ? `<button class="small" data-act="insert" data-what="line" data-speaker="${esc(scene.call)}" ${at}>+ ${esc(scene.call)}'s line</button>` : ""}<button class="small" data-act="insert" data-what="choice" ${at}>+ Choice</button><button class="small" data-act="addSound" ${at} title="A sound played on V at this point">+ Sound</button></div>`;
    }
    if (r.kind === "choice") {
      return `<div class="row choice ${d}"><span class="grow">◆ Choice <button class="small" data-act="addOption" data-choice="${esc(JSON.stringify(r.choice))}">+ Option</button></span>${tools({ up: !r.first, down: !r.last, attrs: `${at} data-what="choice"`, act: "item" })}</div>`;
    }
    if (r.kind === "sound") return `<div class="row set ${d}"><span class="grow">♪ sound ${soundLink("sound", r.event, r.path)}</span>${tools({ up: !r.first, down: !r.last, attrs: `${at} data-what="sound"`, act: "item" })}</div>`;
    if (r.kind === "set") return `<div class="row set ${d}"><span class="grow"># ${esc(r.words)}</span>${tools({ up: !r.first, down: !r.last, attrs: `${at} data-what="set"`, act: "item" })}</div>`;
    if (r.kind === "option") {
      const opts = [`<option value="">the scene goes on</option>`, ...model.beatNames.map((n) => `<option value="${esc(n.name)}"${n.name === r.go ? " selected" : ""}>${esc(n.objective)} (${esc(n.name)})</option>`)].join("");
      const attrs = `data-choice="${esc(JSON.stringify(r.choice))}" data-option-name="${esc(r.text)}"`;
      const key = esc(JSON.stringify(r.path));
      const pick = (attr, title, list, value) => `<select ${attr}="${key}" title="${esc(title)}">${list.map(([v, words]) => `<option value="${esc(v)}"${v === value ? " selected" : ""}>${esc(words)}</option>`).join("")}</select>`;
      const auto = r.mainSet === undefined;
      const colour = pick("data-main-of", "Yellow options move the story on, as the game marks them. Auto: yellow when the option goes to a beat or sets a fact.",
        [["", `${r.main ? "Yellow" : "White"} (auto)`], ["yes", "Yellow"], ["no", "White"]], auto ? "" : r.mainSet ? "yes" : "no");
      const condition = pick("data-cond-of", "Who can pick it: a lifepath only, an attribute check (locked below it), or a payment (taken on choosing)", [["", "Anyone"], ...Lifepaths, ...Checks, ["pay", "Pay eddies"]], r.condition ?? "");
      const extra = r.condition?.startsWith("check:")
        ? pick("data-diff-of", "How hard: the number grows with V's level", Difficulties.map((x) => [x, x]), r.difficulty)
        : r.condition === "pay" ? `<input type="text" class="pay" data-pay-of="${key}" value="${esc(r.pay)}" placeholder="500 or medium" title="Eddies, or a difficulty: a price that grows with V's level">` : "";
      return `<div class="row option ${d}${r.main ? " main" : ""}">▸ ${r.tag ? `<span class="tag">[${esc(r.tag)}]</span>` : ""}<input type="text" class="option-text" value="${esc(r.text)}" ${attrs} title="The option, as the player sees it">
        <span class="muted">goes on to</span> <select data-option="${key}">${opts}</select>${tools({ up: !r.first, down: !r.last, attrs, act: "option" })}
        <div class="kind">${colour}${condition}${extra}</div></div>`;
    }
    const key = esc(JSON.stringify(r.path));
    const speaker = scene.speakers.length > 1
      ? `<select data-speaker-of="${key}">${scene.speakers.map((s) => `<option${s === r.speaker ? " selected" : ""}>${esc(s)}</option>`).join("")}</select>`
      : `<b>${esc(r.speaker)}</b>`;
    const spoken = r.say ? "Say" : "the line";
    return `<div class="row line ${d}">
      <div class="said">${speaker}<input type="text" class="line-text" data-text-of="${key}" value="${esc(r.text)}" title="The subtitle. Tags such as [whispers] are spoken, and left out of the subtitle.">
        <span class="status ${r.status}">${StatusWords[r.status]}</span>
        ${takeButtons(r)}
        <button class="small" data-act="generate" data-scene="${esc(scene.name)}" data-line="${key}" title="Voice ${spoken} through EDGEwave">${r.status === "none" ? "Generate" : "Regenerate"}</button>
        ${tools({ up: !r.first, down: !r.last, attrs: `${at} data-what="line"`, act: "item" })}</div>
      <div class="voice">
        <label>Direction</label><input type="text" data-line="${key}" data-field="direction" value="${esc(r.direction)}" placeholder="How it is spoken, in plain words: tired, half to themself">
        <label>Say</label><input type="text" data-line="${key}" data-field="say" value="${esc(r.say)}" placeholder="Only when the spoken words differ from the line: [sighs] Long day, man." title="What is spoken, when it differs from the line above. While Say is set, Generate speaks Say: changing the line changes only the subtitle.">
      </div>${r.differs ? `<div class="note">Spoken words differ from the subtitle.</div>` : ""}</div>`;
  }

  /** ▶ F and ▶ M for V's two takes, ▶ for anyone else's one; greyed out until there is a take. */
  function takeButtons(r) {
    const stale = r.status === "stale" ? " (made before the line changed)" : "";
    const button = (label, uri, who) => `<button class="small play" data-act="play" data-take="${esc(uri ?? "")}"${uri ? ` title="Play ${who} take${stale}"` : ' disabled title="No take yet"'}>${label}</button>`;
    return r.speaker === "V"
      ? button("▶ F", r.female, "the female V's") + button("▶ M", r.male, "the male V's")
      : button("▶", r.female ?? r.male, "the");
  }

  // One take plays at a time; a second click on the playing one stops it.
  let playing;
  function play(button) {
    const uri = button.dataset.take;
    const same = playing && playing.uri === uri;
    if (playing) { playing.audio.pause(); playing.button?.classList.remove("on"); playing = undefined; }
    if (same || !uri) return;
    const audio = new Audio(uri);
    playing = { uri, audio, button };
    button.classList.add("on");
    const done = () => { if (playing?.audio === audio) { button.classList.remove("on"); playing = undefined; } };
    audio.addEventListener("ended", done);
    audio.play().catch(done);
  }

  function checklist() {
    if (!model.checklist.length) return "";
    const open = model.checklist.filter((i) => !i.done).length;
    return `<section><h2>Checklist</h2><p class="muted">${open} open, ${model.checklist.length - open} done. Open items never stop the quest from playing.</p><ul class="checklist">${model.checklist.map((i, k) =>
      `<li><input type="checkbox" data-todo="${k}"${i.done ? " checked" : ""}><span class="${i.done ? "done" : ""}">${esc(i.do)}</span>${i.tool ? `<span class="tool">${esc(i.tool)}</span>` : ""}</li>`).join("")}</ul></section>`;
  }

  app.addEventListener("click", (e) => {
    if (swallowClick) { swallowClick = false; return; } // the end of a pan, not a click
    const t = e.target.closest("[data-act],[data-yaml],[data-beat],[data-select],[data-zoom]");
    if (!t) return;
    if (t.dataset.zoom) {
      const vp = viewport();
      if (t.dataset.zoom === "fit") { view = fitView(); applyView(); save(); }
      else zoomAt(t.dataset.zoom === "in" ? 1.25 : t.dataset.zoom === "out" ? 0.8 : 1 / view.z, vp.clientWidth / 2, vp.clientHeight / 2);
      return;
    }
    if (t.dataset.yaml !== undefined) return post({ type: "yaml", line: Number(t.dataset.yaml) || undefined });
    if (t.dataset.select) return select(t.dataset.select, true);
    const act = t.dataset.act;
    if (!act && t.classList.contains("card")) {
      // A double-click is counted here, from two clicks on the same beat: the first click's redraw replaces the
      // block, so the browser's own dblclick never comes (EDGEweb's script with real mouse input, 2026-12-28).
      const beat = t.dataset.beat, now = Date.now(), twice = lastClick.beat === beat && now - lastClick.at < 500;
      lastClick = twice ? { beat: "", at: 0 } : { beat, at: now };
      if (twice) return openDetails(beat);
      if (beat !== selected) select(beat); // the beat chosen already: no redraw, so a double-click stays on its block
      return;
    }
    if (act === "details") return openDetails(t.dataset.beat);
    if (act === "toggleDetail") { detailHidden = !detailHidden; save(); return render(); }
    if (act === "toggleHead") { headHidden = !headHidden; save(); post({ type: "prefs", headHidden }); return render(); } // kept by the extension, for every story
    if (act === "toTab") return post({ type: "toTab" });
    if (act === "fromTab") { detailHidden = false; save(); return post({ type: "fromTab" }); }
    if (act === "addBeat") post({ type: "addBeat", after: t.dataset.after });
    else if (act === "rename") post({ type: "rename", beat: t.dataset.beat });
    else if (act === "delete") post({ type: "delete", beat: t.dataset.beat });
    else if (act === "convert") post({ type: "convert" });
    else if (act === "make") post({ type: "make" });
    else if (act === "made") post({ type: "made" });
    else if (act === "sectorView") post({ type: "sectorView", place: t.dataset.place });
    else if (act === "refresh") { view = undefined; moved = {}; save(); post({ type: "layout" }); } // forgets the places kept
    else if (act === "play") play(t);
    else if (act === "generate") post({ type: "generate", scene: t.dataset.scene, line: t.dataset.line ? JSON.parse(t.dataset.line) : undefined });
    else if (act === "insert") post({ type: "insert", list: JSON.parse(t.dataset.list), index: Number(t.dataset.index), what: t.dataset.what, speaker: t.dataset.speaker });
    else if (act?.startsWith("item-")) {
      const list = JSON.parse(t.dataset.list), index = Number(t.dataset.index);
      if (act === "item-remove") post({ type: "remove", list, index, what: t.dataset.what });
      else post({ type: "move", list, from: index, to: index + (act === "item-up" ? -1 : 1) });
    } else if (act?.startsWith("option-")) {
      const choice = JSON.parse(t.dataset.choice), option = t.dataset.optionName;
      if (act === "option-remove") post({ type: "removeOption", choice, option });
      else post({ type: "moveOption", choice, option, by: act === "option-up" ? -1 : 1 });
    } else if (act === "addOption") post({ type: "addOption", choice: JSON.parse(t.dataset.choice) });
    else if (act === "addStep") post({ type: "addStep", beat: t.dataset.beat });
    else if (act === "addSound") post({ type: "addSound", list: JSON.parse(t.dataset.list), index: Number(t.dataset.index) });
    else if (act === "openScene") post({ type: "openScene", path: t.dataset.path });
    else if (act === "caller") post({ type: "caller", scene: t.dataset.scene });
    else if (act === "editSound") post({ type: "editSound", at: JSON.parse(t.dataset.at), kind: t.dataset.kind, event: t.dataset.event });
    else if (act?.startsWith("step-")) {
      const beat = t.dataset.beat, index = Number(t.dataset.step);
      if (act === "step-remove") post({ type: "removeStep", beat, index });
      else post({ type: "moveStep", beat, from: index, to: index + (act === "step-up" ? -1 : 1) });
    }
  });
  // A double-click on a block opens its page, as on EDGEfactory's canvas (it renamed the beat before the study).
  // The browser's own double-click, when the block was still there for it; two clicks counted above do the same.
  let lastClick = { beat: "", at: 0 };
  app.addEventListener("dblclick", (e) => {
    const card = e.target.closest(".card");
    if (card && !e.target.closest(".out") && Date.now() - openedAt > 600) openDetails(card.dataset.beat);
  });
  let openedAt = 0;
  function openDetails(beat) {
    openedAt = Date.now();
    if (inTab) post({ type: "toTab" }); // shows the tab, which follows the beat chosen below
    else detailHidden = false;
    select(beat);
    showCard(beat);
  }
  app.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.hp) {
      const kind = app.querySelector('[data-hp="repeat-kind"]');
      const hours = app.querySelector('[data-hp="every"]');
      if (t.dataset.hp === "repeat-kind" || t.dataset.hp === "every") return post({ type: "happening", field: "repeat", value: kind.value === "once" ? "once" : Number(hours.value) || 24 });
      if (t.dataset.hp === "called") return post({ type: "happening", field: "called", value: t.checked });
      if (t.dataset.hp === "chance") return post({ type: "happening", field: "chance", value: t.value === "" ? undefined : Number(t.value) });
      return post({ type: "happening", field: t.dataset.hp, value: t.value.trim() || undefined });
    }
    if (t.dataset.exit !== undefined) post({ type: "exit", scene: t.dataset.scene, exit: t.dataset.exit, beat: t.value });
    else if (t.dataset.option) post({ type: "go", option: JSON.parse(t.dataset.option), beat: t.value });
    else if (t.dataset.mainOf) post({ type: "optionKind", option: JSON.parse(t.dataset.mainOf), change: { main: t.value === "" ? null : t.value === "yes" } });
    else if (t.dataset.condOf) {
      const [kind, which] = t.value.split(":");
      const change = !kind ? { condition: null } : kind === "lifepath" ? { lifepath: which } : kind === "check" ? { check: { attribute: which, difficulty: "medium" } } : { pay: "medium" };
      post({ type: "optionKind", option: JSON.parse(t.dataset.condOf), change });
    } else if (t.dataset.diffOf) {
      const attribute = app.querySelector(`[data-cond-of="${CSS.escape(t.dataset.diffOf)}"]`).value.split(":")[1];
      post({ type: "optionKind", option: JSON.parse(t.dataset.diffOf), change: { check: { attribute, difficulty: t.value } } });
    } else if (t.dataset.payOf) {
      const v = t.value.trim().toLowerCase();
      post({ type: "optionKind", option: JSON.parse(t.dataset.payOf), change: { pay: /^\d+$/.test(v) ? Number(v) : v } });
    }
    else if (t.dataset.onOf) post({ type: "soundOn", at: JSON.parse(t.dataset.onOf), on: t.value.trim() });
    else if (t.dataset.then) post({ type: "then", beat: t.dataset.then, then: t.value });
    else if (t.dataset.todo !== undefined) post({ type: "todo", index: Number(t.dataset.todo), done: t.checked });
    else if (t.dataset.optionName !== undefined) { if (t.value.trim() && t.value.trim() !== t.dataset.optionName) post({ type: "renameOption", choice: JSON.parse(t.dataset.choice), option: t.dataset.optionName, to: t.value }); else t.value = t.dataset.optionName; }
    else if (t.dataset.textOf) { if (t.value.trim()) post({ type: "line", line: JSON.parse(t.dataset.textOf), text: t.value }); else render(); }
    else if (t.dataset.speakerOf) post({ type: "line", line: JSON.parse(t.dataset.speakerOf), speaker: t.value });
    else if (t.dataset.field) {
      const line = t.dataset.line;
      const field = (f) => app.querySelector(`[data-line="${CSS.escape(line)}"][data-field="${f}"]`)?.value ?? "";
      post({ type: "voice", line: JSON.parse(line), direction: field("direction"), say: field("say") });
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches?.("input[type=text]")) e.target.blur();
  });

  /** Shows a beat's page below the board; from a link on a page, its card is brought into view too. */
  function select(name, fromLink = false) {
    selected = name;
    save();
    render();
    const detail = app.querySelector(".detail");
    if (detail) detail.scrollTop = 0;
    post({ type: "selected", beat: name }); // the other view (the beat page's tab, or its Storyboard) follows
    if (fromLink && !pageOnly) showCard(name);
  }

  // A click flashes its button for 100 ms (EDGEfx's buttons.css), a script's too. A redraw in that time puts the
  // flash on the new copy of the button, found by its attributes.
  let flash;
  const signature = (b) => [...b.attributes].filter((a) => a.name !== "class").map((a) => `${a.name}=${a.value}`).join("|") + "|" + b.textContent;
  const hit = (b, ms) => { b.classList.add("hit"); setTimeout(() => b.classList.remove("hit"), ms); };
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    flash = { sig: signature(b), until: Date.now() + 100 };
    hit(b, 100);
  }, true); // the capture phase, so a click stopped on the way still flashes
  const keepFlash = () => {
    const left = flash ? flash.until - Date.now() : 0;
    if (left <= 0) return;
    const b = [...app.querySelectorAll("button")].find((x) => signature(x) === flash.sig);
    if (b) hit(b, left);
  };

  post({ type: "ready" });
  // Asks again until the story comes: the first ask can go unanswered while the extension is busy, such as building the game's index.
  const asking = setInterval(() => { if (model) clearInterval(asking); else post({ type: "ready" }); }, 3000);
})();
