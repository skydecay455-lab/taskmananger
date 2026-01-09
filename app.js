// ====== APIs from the prompt ======
const BOARD_LIST_URL =
  "https://raw.githubusercontent.com/devchallenges-io/curriculum/refs/heads/main/4-frontend-libaries/challenges/group_1/data/task-manager/list.json";

// Cover image: simple random image service (no API key)
const randomCoverUrl = () =>
  `https://picsum.photos/seed/${crypto.randomUUID()}/800/300`;

// Random logo (also no API key)
const randomLogoUrl = () =>
  `https://api.dicebear.com/9.x/shapes/svg?seed=${encodeURIComponent(
    crypto.randomUUID()
  )}`;

// ====== Defaults ======
const DEFAULT_COLUMNS = [
  { id: "backlog", name: "Backlog" },
  { id: "in-progress", name: "In Progress" },
  { id: "in-review", name: "In Review" },
  { id: "completed", name: "Completed" },
];

const TAG_OPTIONS = [
  { id: "design", label: "Design" },
  { id: "frontend", label: "Frontend" },
  { id: "backend", label: "Backend" },
  { id: "bug", label: "Bug" },
  { id: "urgent", label: "Urgent" },
  { id: "research", label: "Research" },
];

// ====== State ======
let boards = [];
let activeBoardId = null;
let selectedTaskId = null;

// boardData shape in memory:
// boards = [{ id, name, logo, endpoint?, columns:[...], tasks:[{id,title,status,tags[],cover?}] }]

// ====== Storage ======
const LS_KEY = "tm_vanilla_v1";

function loadLocal() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
function saveLocal() {
  localStorage.setItem(LS_KEY, JSON.stringify({ boards, activeBoardId }));
}

// ====== DOM ======
const el = {
  boardsList: document.getElementById("boardsList"),
  boardsCount: document.getElementById("boardsCount"),

  activeBoardLogo: document.getElementById("activeBoardLogo"),
  activeBoardName: document.getElementById("activeBoardName"),
  activeBoardMeta: document.getElementById("activeBoardMeta"),

  columnsWrap: document.getElementById("columnsWrap"),

  deleteBoardBtn: document.getElementById("deleteBoardBtn"),
  addBoardBtn: document.getElementById("addBoardBtn"),

  themeBtn: document.getElementById("themeBtn"),

  selectedBadge: document.getElementById("selectedBadge"),
  taskNameInput: document.getElementById("taskNameInput"),
  taskStatusSelect: document.getElementById("taskStatusSelect"),

  coverImg: document.getElementById("coverImg"),
  coverEmpty: document.getElementById("coverEmpty"),
  addCoverBtn: document.getElementById("addCoverBtn"),
  removeCoverBtn: document.getElementById("removeCoverBtn"),

  tagsChips: document.getElementById("tagsChips"),
  tagPicker: document.getElementById("tagPicker"),
  clearTagsBtn: document.getElementById("clearTagsBtn"),

  addTaskBtn: document.getElementById("addTaskBtn"),
};

// ====== Helpers ======
function uid(prefix = "t") {
  return `${prefix}_${crypto.randomUUID()}`;
}

function getActiveBoard() {
  return boards.find((b) => b.id === activeBoardId) || null;
}

function getSelectedTask(board) {
  if (!board) return null;
  return board.tasks.find((t) => t.id === selectedTaskId) || null;
}

function statusLabel(statusId, board) {
  const c = board.columns.find((x) => x.id === statusId);
  return c ? c.name : statusId;
}

function ensureDefaultBoardShape(board) {
  if (!board.columns || !board.columns.length) board.columns = [...DEFAULT_COLUMNS];
  if (!board.tasks) board.tasks = [];
  return board;
}

// ====== Theme ======
function initTheme() {
  const saved = localStorage.getItem("tm_theme");
  const isDark =
    saved === "dark" ||
    (!saved && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);

  document.documentElement.classList.toggle("dark", isDark);

  el.themeBtn.addEventListener("click", () => {
    const nowDark = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", nowDark);
    localStorage.setItem("tm_theme", nowDark ? "dark" : "light");
  });
}

// ====== Fetching ======
async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

async function bootstrap() {
  initTheme();

  // load local first
  const local = loadLocal();
  if (local?.boards?.length) {
    boards = local.boards.map(ensureDefaultBoardShape);
    activeBoardId = local.activeBoardId || boards[0].id;
    renderAll();
    wireEvents();
    return;
  }

  // otherwise fetch from API
  try {
    const list = await fetchJson(BOARD_LIST_URL);
    // list expected: array of boards with endpoint/url
    boards = (list || []).map((b, i) => ({
      id: b.id || `board-${i + 1}`,
      name: b.name || `Board ${i + 1}`,
      logo: b.logo || randomLogoUrl(),
      endpoint: b.endpoint || b.url || b.data || b.board || b.json, // best effort
      columns: [],
      tasks: [],
    }));

    if (!boards.length) throw new Error("No boards from API");

    // Load first board details
    activeBoardId = boards[0].id;
    await loadBoardDetails(activeBoardId);

    // Guarantee default requirements (4 columns + default task in backlog)
    const board = getActiveBoard();
    ensureDefaultBoardShape(board);
    if (!board.tasks.length) {
      board.tasks.push({
        id: uid("task"),
        title: "Default task",
        status: "backlog",
        tags: ["frontend"],
      });
    }

    saveLocal();
    renderAll();
    wireEvents();
  } catch (e) {
    // fallback
    boards = [
      ensureDefaultBoardShape({
        id: "board-1",
        name: "Default board",
        logo: randomLogoUrl(),
        columns: [...DEFAULT_COLUMNS],
        tasks: [
          {
            id: uid("task"),
            title: "Default task",
            status: "backlog",
            tags: ["frontend"],
          },
        ],
      }),
    ];
    activeBoardId = boards[0].id;
    saveLocal();
    renderAll();
    wireEvents();
  }
}

async function loadBoardDetails(boardId) {
  const b = boards.find((x) => x.id === boardId);
  if (!b || !b.endpoint) return;

  try {
    const data = await fetchJson(b.endpoint);

    // We don't know exact JSON shape, so we normalize carefully:
    // Try common keys: columns/lists/statuses, tasks/cards/items
    const columns =
      data.columns || data.lists || data.statuses || data.board?.columns || null;
    const tasks =
      data.tasks || data.cards || data.items || data.board?.tasks || null;

    if (Array.isArray(columns) && columns.length) {
      b.columns = columns.map((c, idx) => ({
        id: c.id || c.key || c.slug || `col-${idx}`,
        name: c.name || c.title || `Column ${idx + 1}`,
      }));
    }
    if (Array.isArray(tasks)) {
      b.tasks = tasks.map((t, idx) => ({
        id: t.id || t.key || `task-${idx}`,
        title: t.title || t.name || "Untitled",
        status: t.status || t.columnId || t.listId || "backlog",
        tags: Array.isArray(t.tags) ? t.tags : [],
        cover: t.cover || t.image || null,
      }));
    }

    ensureDefaultBoardShape(b);
  } catch {
    // ignore and keep defaults
  }
}

// ====== Rendering ======
function renderAll() {
  renderBoards();
  renderActiveBoard();
  renderTaskPanel();
}

function renderBoards() {
  el.boardsCount.textContent = `${boards.length} total`;
  el.boardsList.innerHTML = "";

  boards.forEach((b) => {
    const isActive = b.id === activeBoardId;

    const btn = document.createElement("button");
    btn.className =
      "w-full flex items-center gap-3 rounded-xl border px-3 py-2 text-left transition " +
      (isActive
        ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900"
        : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800");

    btn.innerHTML = `
      <img class="h-9 w-9 rounded-xl object-cover bg-white/10" src="${b.logo}" alt="" />
      <div class="min-w-0">
        <div class="truncate text-sm font-semibold">${escapeHtml(b.name)}</div>
        <div class="text-xs ${isActive ? "text-white/80 dark:text-slate-600" : "text-slate-500 dark:text-slate-400"}">
          ${countAllTasks(b)} tasks
        </div>
      </div>
    `;

    btn.addEventListener("click", async () => {
      activeBoardId = b.id;
      selectedTaskId = null;
      await loadBoardDetails(activeBoardId);
      saveLocal();
      renderAll();
    });

    el.boardsList.appendChild(btn);
  });
}

function renderActiveBoard() {
  const b = getActiveBoard();
  if (!b) return;

  el.activeBoardLogo.src = b.logo;
  el.activeBoardName.textContent = b.name;
  el.activeBoardMeta.textContent = "Drag tasks between columns • Click a task to edit";

  // build status options
  el.taskStatusSelect.innerHTML = "";
  b.columns.forEach((c) => {
    const opt = document.createElement("option");
    opt.value = c.id;
    opt.textContent = c.name;
    el.taskStatusSelect.appendChild(opt);
  });

  // Render columns
  el.columnsWrap.innerHTML = "";

  b.columns.forEach((col) => {
    const colTasks = b.tasks.filter((t) => t.status === col.id);

    const colEl = document.createElement("div");
    colEl.className =
      "rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900";

    colEl.innerHTML = `
      <div class="mb-2 flex items-center justify-between">
        <div class="text-sm font-semibold">${escapeHtml(col.name)}</div>
        <div class="text-xs text-slate-500 dark:text-slate-400">${colTasks.length}</div>
      </div>

      <div class="task-list space-y-2" data-col="${col.id}">
        ${colTasks.map((t) => taskCardHtml(t, selectedTaskId === t.id)).join("")}
      </div>
    `;

    el.columnsWrap.appendChild(colEl);
  });

  // wire task click
  document.querySelectorAll("[data-task]").forEach((node) => {
    node.addEventListener("click", () => {
      selectedTaskId = node.getAttribute("data-task");
      renderAll();
      saveLocal();
    });
  });

  // Drag & drop with SortableJS
  initDnDForColumns();
}

function renderTaskPanel() {
  const b = getActiveBoard();
  const t = getSelectedTask(b);

  // enable/disable
  const hasTask = !!t;
  el.taskNameInput.disabled = !hasTask;
  el.taskStatusSelect.disabled = !hasTask;
  el.addCoverBtn.disabled = !hasTask;
  el.removeCoverBtn.disabled = !hasTask;
  el.clearTagsBtn.disabled = !hasTask;

  if (!hasTask) {
    el.selectedBadge.textContent = "None selected";
    el.taskNameInput.value = "";
    el.coverImg.classList.add("hidden");
    el.coverEmpty.classList.remove("hidden");
    el.tagsChips.innerHTML = "";
    renderTagPicker(null);
    return;
  }

  el.selectedBadge.textContent = "Selected";
  el.taskNameInput.value = t.title;
  el.taskStatusSelect.value = t.status;

  if (t.cover) {
    el.coverImg.src = t.cover;
    el.coverImg.classList.remove("hidden");
    el.coverEmpty.classList.add("hidden");
  } else {
    el.coverImg.classList.add("hidden");
    el.coverEmpty.classList.remove("hidden");
  }

  // Selected tags chips
  el.tagsChips.innerHTML = "";
  (t.tags || []).forEach((tagId) => {
    const opt = TAG_OPTIONS.find((x) => x.id === tagId);
    const chip = document.createElement("button");
    chip.className =
      "rounded-full border border-slate-200 px-3 py-1 text-xs font-medium hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800";
    chip.textContent = opt ? opt.label : tagId;
    chip.title = "Click to remove";
    chip.addEventListener("click", () => {
      t.tags = (t.tags || []).filter((x) => x !== tagId);
      saveLocal();
      renderTaskPanel();
      renderActiveBoard();
    });
    el.tagsChips.appendChild(chip);
  });

  renderTagPicker(t);
}

function renderTagPicker(task) {
  el.tagPicker.innerHTML = "";

  TAG_OPTIONS.forEach((tag) => {
    const isOn = task?.tags?.includes(tag.id);

    const btn = document.createElement("button");
    btn.className =
      "rounded-full px-3 py-1 text-xs font-semibold transition " +
      (isOn
        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
        : "border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800");

    btn.textContent = tag.label;
    btn.disabled = !task;

    btn.addEventListener("click", () => {
      if (!task) return;
      task.tags = task.tags || [];
      if (task.tags.includes(tag.id)) task.tags = task.tags.filter((x) => x !== tag.id);
      else task.tags.push(tag.id);

      saveLocal();
      renderTaskPanel();
      renderActiveBoard();
    });

    el.tagPicker.appendChild(btn);
  });
}

function taskCardHtml(t, isSelected) {
  const tagLabels = (t.tags || [])
    .slice(0, 3)
    .map((id) => TAG_OPTIONS.find((x) => x.id === id)?.label || id);

  return `
    <div data-task="${t.id}"
      class="group cursor-pointer rounded-2xl border p-3 transition
      ${isSelected
        ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900"
        : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:bg-slate-800"}">

      ${
        t.cover
          ? `<img src="${t.cover}" class="mb-2 h-24 w-full rounded-xl object-cover ${isSelected ? "opacity-90" : ""}" alt="" />`
          : ""
      }

      <div class="text-sm font-semibold leading-snug">${escapeHtml(t.title)}</div>

      <div class="mt-2 flex flex-wrap gap-2">
        ${tagLabels
          .map(
            (label) => `
          <span class="rounded-full px-2 py-0.5 text-[11px] font-semibold
            ${isSelected
              ? "bg-white/20 text-white dark:bg-slate-200 dark:text-slate-900"
              : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"}">
            ${escapeHtml(label)}
          </span>`
          )
          .join("")}
      </div>
    </div>
  `;
}

function countAllTasks(board) {
  return (board.tasks || []).length;
}

function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

// ====== Drag & Drop ======
function initDnDForColumns() {
  const b = getActiveBoard();
  if (!b) return;

  document.querySelectorAll(".task-list").forEach((listEl) => {
    const colId = listEl.getAttribute("data-col");

    new Sortable(listEl, {
      group: "tasks",
      animation: 150,
      ghostClass: "opacity-40",
      onEnd: (evt) => {
        const taskId = evt.item.getAttribute("data-task");
        const task = b.tasks.find((x) => x.id === taskId);
        if (!task) return;

        // Update status to the new column
        task.status = colId;

        // Optional: maintain order by rebuilding tasks based on DOM order
        const idsInCol = Array.from(listEl.querySelectorAll("[data-task]")).map((n) =>
          n.getAttribute("data-task")
        );

        // Reorder only within the moved-to column while keeping others stable
        const inCol = b.tasks.filter((t) => t.status === colId);
        const others = b.tasks.filter((t) => t.status !== colId);

        inCol.sort((a, z) => idsInCol.indexOf(a.id) - idsInCol.indexOf(z.id));
        b.tasks = [...others, ...inCol];

        saveLocal();
        renderActiveBoard();
        renderTaskPanel();
      },
    });
  });
}

// ====== Events ======
function wireEvents() {
  el.addTaskBtn.addEventListener("click", () => {
    const b = getActiveBoard();
    if (!b) return;

    const newTask = {
      id: uid("task"),
      title: `New task ${b.tasks.length + 1}`,
      status: "backlog",
      tags: [],
      cover: null,
    };
    b.tasks.unshift(newTask);
    selectedTaskId = newTask.id;

    saveLocal();
    renderAll();
  });

  el.taskNameInput.addEventListener("input", () => {
    const b = getActiveBoard();
    const t = getSelectedTask(b);
    if (!t) return;

    t.title = el.taskNameInput.value.trim() || "Untitled";
    saveLocal();
    renderActiveBoard();
  });

  el.taskStatusSelect.addEventListener("change", () => {
    const b = getActiveBoard();
    const t = getSelectedTask(b);
    if (!t) return;

    t.status = el.taskStatusSelect.value;
    saveLocal();
    renderActiveBoard();
  });

  el.addCoverBtn.addEventListener("click", () => {
    const b = getActiveBoard();
    const t = getSelectedTask(b);
    if (!t) return;

    t.cover = randomCoverUrl();
    saveLocal();
    renderTaskPanel();
    renderActiveBoard();
  });

  el.removeCoverBtn.addEventListener("click", () => {
    const b = getActiveBoard();
    const t = getSelectedTask(b);
    if (!t) return;

    t.cover = null;
    saveLocal();
    renderTaskPanel();
    renderActiveBoard();
  });

  el.clearTagsBtn.addEventListener("click", () => {
    const b = getActiveBoard();
    const t = getSelectedTask(b);
    if (!t) return;

    t.tags = [];
    saveLocal();
    renderTaskPanel();
    renderActiveBoard();
  });

  el.addBoardBtn.addEventListener("click", () => {
    const newBoard = ensureDefaultBoardShape({
      id: uid("board"),
      name: "Default board",
      logo: randomLogoUrl(),
      columns: [...DEFAULT_COLUMNS],
      tasks: [
        {
          id: uid("task"),
          title: "Default task",
          status: "backlog",
          tags: ["frontend"],
        },
      ],
    });

    boards.unshift(newBoard);
    activeBoardId = newBoard.id;
    selectedTaskId = null;

    saveLocal();
    renderAll();
  });

  el.deleteBoardBtn.addEventListener("click", () => {
    if (boards.length <= 1) {
      alert("You need at least 1 board.");
      return;
    }
    const idx = boards.findIndex((b) => b.id === activeBoardId);
    if (idx === -1) return;

    const ok = confirm("Delete this board?");
    if (!ok) return;

    boards.splice(idx, 1);
    activeBoardId = boards[0].id;
    selectedTaskId = null;

    saveLocal();
    renderAll();
  });
}

// ====== Start ======
bootstrap();
