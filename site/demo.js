const byId = (id) => document.getElementById(id);
const browser = byId("browser");
const demo = byId("demo");
const alpha = byId("alpha");
const query = byId("query");
const results = byId("results");
const mobile = matchMedia("(max-width:650px)");
const icon = (name) => '<svg aria-hidden="true"><use href="#' + name + '"/></svg>';

// All sample tabs are local. Opening an external address requires a separate click.
const spaces = [
  {
    name: "Personal",
    icon: "house",
    tone: "sky",
    tabs: [
      [
        "Weekend on the coast",
        "mountain",
        "Walk the headland just after breakfast. Follow the lighthouse trail to the little cove, then take the long way home along the water.",
      ],
      [
        "Reading list",
        "book",
        "On the nightstand this week — a field guide to seabirds, a history of type, and the paperback from the ferry terminal.",
      ],
      [
        "Sourdough notes",
        "note",
        "Friday evening, feed the starter. Saturday morning, mix the dough and fold it between cups of coffee.",
      ],
    ],
  },
  {
    name: "Work",
    icon: "case",
    tone: "lilac",
    tabs: [
      [
        "Studio journal",
        "book",
        "We’re working on a new identity for a tiny coastal bookshop. The first sketches are inspired by the lettering on old ferry tickets.",
      ],
      [
        "Design review",
        "note",
        "Check the wordmark at small sizes. Compare the window lettering against the printed bookmarks.",
      ],
      [
        "Field research",
        "mountain",
        "Visit the old pier at low tide to photograph the painted signs along the shore.",
      ],
    ],
  },
  {
    name: "Travel",
    icon: "compass",
    tone: "mint",
    tabs: [
      [
        "Lighthouse trail",
        "mountain",
        "Start at the harbor and follow the ridge north. Bring a windbreaker and a pair of binoculars.",
      ],
      [
        "Packing list",
        "note",
        "Camera, notebook, spare film, ferry tickets, a soft scarf and a thermos for coffee.",
      ],
      [
        "Pocket guide",
        "book",
        "Three stops for a slow afternoon — the market, the marine museum and the café overlooking the bay.",
      ],
    ],
  },
];
let current = spaces[0];
const colors = { sky: "#74ace9", mint: "#68bfa8", rose: "#e395a8", lilac: "#ad98eb", plain: "#b8bec5" };
const favorites = {
  YouTube:
    '<rect x="1" y="5" width="22" height="14" rx="4" fill="#ef2532"/><path fill="white" d="M10 9v6l6-3z"/>',
  Figma:
    '<rect x="5" y="1" width="10" height="7" rx="3.5" fill="#f24e1e"/><path fill="#ff7262" d="M12 1h3.5a3.5 3.5 0 0 1 0 7H12z"/><path fill="#a259ff" d="M12 8v7H8.5a3.5 3.5 0 0 1 0-7Z"/><circle fill="#1abcfe" cx="15.5" cy="11.5" r="3.5"/><path fill="#0acf83" d="M12 15v3.5A3.5 3.5 0 1 1 8.5 15Z"/>',
  Spotify:
    '<circle cx="12" cy="12" r="11" fill="#1db954"/><path d="M5 9q7-2.5 14 1M6 12.5q6-2 12 1M7 16q5-1.5 10 1" stroke="#072819"/>',
  Wikipedia: '<text x="1" y="20" font-family="serif" font-size="23" fill="currentColor">W</text>',
};
function button(label, html, run, active) {
  const el = document.createElement("button");
  el.title = label;
  el.setAttribute("aria-label", label);
  el.innerHTML = html;
  el.onclick = run;
  if (active !== undefined) el.setAttribute("aria-pressed", active);
  return el;
}
for (const [name, mark] of Object.entries(favorites)) {
  const domain = name.toLowerCase() + (name === "Wikipedia" ? ".org" : ".com");
  byId("pinned").append(
    button("Open " + name + " in a new tab", '<svg viewBox="0 0 24 24">' + mark + "</svg>", () =>
      window.open("https://" + domain, "_blank", "noopener,noreferrer"),
    ),
  );
}
function panel(open) {
  browser.classList.toggle("compact", !open);
  byId("sidebar").setAttribute("aria-expanded", open);
}
function appearance() {
  browser.dataset.tone = current.tone;
  for (const group of ["swatches", "palette"]) {
    byId(group).replaceChildren(
      ...Object.entries(colors).map(([name, color]) => {
        const el = button(
          name[0].toUpperCase() + name.slice(1),
          "",
          () => {
            current.tone = name;
            appearance();
            byId(group).querySelector("[aria-pressed=true]").focus({ preventScroll: true });
          },
          current.tone === name,
        );
        el.style.setProperty("--color", color);
        return el;
      }),
    );
  }
  const dark = browser.classList.contains("dark");
  byId("mode").innerHTML = icon(dark ? "sun" : "moon");
  byId("mode").setAttribute("aria-pressed", dark);
}
function show(space, tab = space.selected) {
  current = space;
  current.selected = tab;
  closePopups();
  query.value = "";
  byId("workspace").innerHTML = icon(space.icon) + space.name + icon("down");
  for (const group of ["switcher", "spaces"]) {
    byId(group).replaceChildren(
      ...spaces.map((s) =>
        button(s.name, icon(s.icon) + (group === "spaces" ? s.name : ""), () => show(s), s === space),
      ),
    );
  }
  byId("new").setAttribute("aria-pressed", !tab);
  byId("tabs").replaceChildren(
    ...space.tabs.map((item) => {
      return button(
        item[0],
        icon(item[1]) + "<span>" + item[0] + "</span>",
        () => show(space, item),
        item === tab,
      );
    }),
  );
  byId("home").hidden = !!tab;
  const article = byId("sample");
  article.hidden = !tab;
  byId("address").textContent = tab ? "journal.example" : "";
  if (tab) {
    article.innerHTML =
      "<small>FIELD NOTES &nbsp; / &nbsp; " +
      space.name +
      "</small><h3>" +
      tab[0] +
      "</h3><p>" +
      tab[2] +
      '</p><img src="assets/coast.webp" alt="A lighthouse above a blue cove">';
    article.scrollTop = 0;
  }
  appearance();
  if (mobile.matches) panel(false);
}
function newTab() {
  show(current, null);
  query.focus({ preventScroll: true });
}
function closePopups() {
  results.hidden = true;
  for (const id of ["workspace", "customize"]) {
    const trigger = byId(id);
    byId(trigger.getAttribute("aria-controls")).hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  }
}
for (const id of ["workspace", "customize"]) {
  const trigger = byId(id);
  const popup = byId(trigger.getAttribute("aria-controls"));
  trigger.onclick = () => {
    const open = popup.hidden;
    closePopups();
    popup.hidden = !open;
    trigger.setAttribute("aria-expanded", open);
  };
}
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest(".search,.popup,#workspace,#customize")) closePopups();
  if (mobile.matches && !e.target.closest("aside,#sidebar")) panel(false);
});
byId("hide").onclick = () => {
  panel(false);
  byId("sidebar").focus();
};
byId("sidebar").onclick = () => panel(browser.classList.contains("compact"));
mobile.onchange = () => panel(!mobile.matches);
byId("new").onclick = newTab;
byId("mode").onclick = () => {
  browser.classList.toggle("dark");
  appearance();
};

let cursor = 0;
function find() {
  const text = query.value.trim().toLowerCase();
  results.replaceChildren();
  for (const s of spaces)
    for (const t of s.tabs) {
      if ((t[0] + " " + s.name).toLowerCase().includes(text)) {
        results.append(
          button(t[0] + " in " + s.name, icon(t[1]) + "<span>" + t[0] + " · " + s.name + "</span>", () =>
            show(s, t),
          ),
        );
      }
    }
  if (/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}([/?#]\S*)?$/.test(text)) {
    const link = document.createElement("a");
    const address = query.value.trim();
    let destination;
    try {
      destination = new URL(/^https?:/i.test(address) ? address : "https://" + address);
    } catch {
      results.innerHTML = "<p>Check the web address.</p>";
      results.hidden = false;
      return;
    }
    link.href = destination.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open " + destination.hostname + " ↗";
    results.append(link);
  }
  cursor = 0;
  if (!results.childElementCount)
    results.innerHTML = "<p>No sample tabs found. Try “coast” or a web address.</p>";
  else results.firstChild.classList.add("chosen");
  results.hidden = false;
  results.scrollTop = 0;
}
query.oninput = query.onfocus = query.onclick = find;
query.onkeydown = (e) => {
  const items = results.querySelectorAll("button,a");
  if (!items.length || results.hidden) return;
  if (e.key === "Enter") items[cursor].click();
  if (["ArrowDown", "ArrowUp"].includes(e.key)) {
    e.preventDefault();
    items[cursor].classList.remove("chosen");
    cursor = (cursor + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[cursor].classList.add("chosen");
    items[cursor].scrollIntoView({ block: "nearest" });
  }
};
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !alpha.open && !e.ctrlKey && !e.metaKey && e.target !== query) {
    e.preventDefault();
    newTab();
    query.scrollIntoView({ block: "center" });
  }
  if (e.key === "Escape") {
    if (!results.hidden || browser.querySelector(".popup:not([hidden])")) {
      e.preventDefault();
      closePopups();
      query.blur();
    } else if (mobile.matches && !browser.classList.contains("compact")) {
      e.preventDefault();
      panel(false);
    }
  }
});
function launch(action) {
  if (alpha.open) alpha.close();
  byId("dock").style.height = browser.offsetHeight + "px";
  demo.append(browser);
  demo.showModal();
  closePopups();
  if (action === "space") {
    show(spaces[1]);
    panel(true);
  }
  if (action === "read") {
    show(spaces[0], spaces[0].tabs[0]);
    panel(false);
  }
  if (action === "search") {
    if (mobile.matches) panel(false);
    newTab();
  }
  byId("zoom").hidden = true;
}
demo.onclose = () => {
  closePopups();
  byId("dock").append(browser);
  byId("dock").style.height = "";
  byId("zoom").hidden = false;
};
byId("try").onclick = byId("zoom").onclick = () => launch("start");
byId("availability").onclick = () => alpha.showModal();
for (const el of document.querySelectorAll("[data-action]")) el.onclick = () => launch(el.dataset.action);
for (const dialog of [alpha, demo]) {
  dialog.querySelector(".dismiss").onclick = () => dialog.close();
  dialog.addEventListener("click", (e) => {
    const bounds = dialog.getBoundingClientRect();
    if (
      e.target === dialog &&
      (e.clientX < bounds.left ||
        e.clientX > bounds.right ||
        e.clientY < bounds.top ||
        e.clientY > bounds.bottom)
    )
      dialog.close();
  });
}
for (const space of spaces) space.selected = null;
show(current);
