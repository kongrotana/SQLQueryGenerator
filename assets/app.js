/* SQL Query Generator - app.js (no dependencies) */

const $ = (id) => document.getElementById(id);

const state = {
  schema: {},         // { tableName: [col1, col2, ...] }
  selectedTable: "",
  selectedCols: new Set(["*"]),
  where: [],          // for SELECT
  whereUpdate: [],    // for UPDATE
  whereDelete: [],    // for DELETE
  insertPairs: [],    // [{col, val, raw}]
  setPairs: [],       // [{col, val, raw}]
  history: [],
};

const STORAGE_KEYS = {
  schema: "sqlgen_schema_v1",
  ddl: "sqlgen_ddl_v1",
  theme: "sqlgen_theme_v1",
  history: "sqlgen_history_v1",
};

function nowStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/* -------------------------
   Theme
-------------------------- */
function loadTheme() {
  const saved = localStorage.getItem(STORAGE_KEYS.theme);
  if (saved) document.documentElement.setAttribute("data-theme", saved);
}
function toggleTheme() {
  const cur = document.documentElement.getAttribute("data-theme") || "dark";
  const next = cur === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem(STORAGE_KEYS.theme, next);
}

/* -------------------------
   Schema parsing (DDL)
-------------------------- */
/**
 * Very practical DDL parser:
 * - Finds CREATE TABLE blocks
 * - Extracts column names (ignores constraints lines)
 * Works with common SQL Server/MySQL/SQLite patterns.
 */
function parseDDL(ddlText) {
  const out = {};
  const text = ddlText || "";
  // Remove /* */ comments
  const noBlockComments = text.replace(/\/\*[\s\S]*?\*\//g, " ");
  // Remove -- comments
  const noLineComments = noBlockComments.replace(/--.*$/gm, "");

  // CREATE TABLE ... ( ... );
  const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([\[\]`"']?)([A-Za-z_][\w.$]*?)\1\s*\(([\s\S]*?)\)\s*;?/gi;
  let m;
  while ((m = re.exec(noLineComments)) !== null) {
    const tableName = m[2].split(".").pop(); // keep last part if schema.table
    const body = m[3];

    const cols = [];
    // Split by lines first (more stable than splitting by commas due to decimal(10,2))
    const lines = body.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

    for (let line of lines) {
      // remove trailing commas
      line = line.replace(/,+\s*$/, "");
      if (!line) continue;

      const upper = line.toUpperCase();
      // ignore constraint-only lines
      if (upper.startsWith("PRIMARY KEY") ||
          upper.startsWith("FOREIGN KEY") ||
          upper.startsWith("CONSTRAINT") ||
          upper.startsWith("UNIQUE") ||
          upper.startsWith("CHECK") ||
          upper.startsWith("KEY") ||
          upper.startsWith("INDEX")) {
        continue;
      }

      // Column name can be: [Col], `Col`, "Col", Col
      const colMatch = line.match(/^(?:\[(.+?)\]|`(.+?)`|"(.+?)"|([A-Za-z_][\w$]*))/);
      const col = (colMatch && (colMatch[1] || colMatch[2] || colMatch[3] || colMatch[4])) || null;
      if (!col) continue;

      cols.push(col);
    }

    if (cols.length) out[tableName] = Array.from(new Set(cols));
  }
  return out;
}

function renderTablesPanel() {
  const panel = $("tablesPanel");
  panel.innerHTML = "";
  const tables = Object.keys(state.schema);

  if (!tables.length) {
    panel.innerHTML = `<div class="muted">No tables found.</div>`;
    return;
  }

  for (const t of tables) {
    const div = document.createElement("div");
    div.style.marginBottom = "10px";
    const cols = state.schema[t];
    div.innerHTML = `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
        <div><b>${escapeHtml(t)}</b> <span class="muted">(${cols.length} cols)</span></div>
      </div>
      <div class="small muted" style="margin-top:6px; line-height:1.6;">
        ${cols.map(c => `<code>${escapeHtml(c)}</code>`).join(" ")}
      </div>
    `;
    panel.appendChild(div);
  }
}

function fillTableSelect() {
  const sel = $("tableSelect");
  sel.innerHTML = "";
  const tables = Object.keys(state.schema);
  if (!tables.length) {
    sel.innerHTML = `<option value="" selected disabled>— parse schema first —</option>`;
    return;
  }
  sel.innerHTML = `<option value="" selected disabled>Choose table…</option>`;
  for (const t of tables) {
    const opt = document.createElement("option");
    opt.value = t;
    opt.textContent = t;
    sel.appendChild(opt);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[ch]));
}

/* -------------------------
   Column pills (multi-select)
-------------------------- */
function setSelectedColsDefault() {
  state.selectedCols = new Set(["*"]);
}

function renderColumnsMulti() {
  const box = $("columnsSelect");
  box.innerHTML = "";
  const table = state.selectedTable;
  if (!table || !state.schema[table]) {
    box.innerHTML = `<div class="muted">Select a table…</div>`;
    return;
  }
  const cols = state.schema[table];

  const makePill = (label, isActive, onClick) => {
    const pill = document.createElement("div");
    pill.className = "pill" + (isActive ? " active" : "");
    pill.innerHTML = `<span class="dot"></span><span>${escapeHtml(label)}</span>`;
    pill.addEventListener("click", onClick);
    return pill;
  };

  // Star pill
  box.appendChild(makePill("*", state.selectedCols.has("*"), () => {
    if (state.selectedCols.has("*")) {
      // if '*' already selected, do nothing
      return;
    }
    state.selectedCols = new Set(["*"]);
    renderColumnsMulti();
    fillOrderBy();
  }));

  for (const c of cols) {
    box.appendChild(makePill(c, state.selectedCols.has(c), () => {
      // selecting any column removes '*'
      if (state.selectedCols.has("*")) state.selectedCols.delete("*");
      if (state.selectedCols.has(c)) state.selectedCols.delete(c);
      else state.selectedCols.add(c);
      if (state.selectedCols.size === 0) state.selectedCols.add("*");
      renderColumnsMulti();
      fillOrderBy();
    }));
  }
}

function fillOrderBy() {
  const sel = $("orderByCol");
  sel.innerHTML = "";
  const table = state.selectedTable;
  if (!table || !state.schema[table]) {
    sel.innerHTML = `<option value="" selected>(none)</option>`;
    return;
  }
  sel.innerHTML = `<option value="" selected>(none)</option>`;
  for (const c of state.schema[table]) {
    const opt = document.createElement("option");
    opt.value = c;
    opt.textContent = c;
    sel.appendChild(opt);
  }
}

/* -------------------------
   WHERE builder
-------------------------- */
const OPS = [
  { v: "=", t: "=" },
  { v: "!=", t: "!=" },
  { v: ">", t: ">" },
  { v: ">=", t: ">=" },
  { v: "<", t: "<" },
  { v: "<=", t: "<=" },
  { v: "LIKE", t: "LIKE" },
  { v: "IN", t: "IN" },
  { v: "BETWEEN", t: "BETWEEN" },
  { v: "IS NULL", t: "IS NULL" },
  { v: "IS NOT NULL", t: "IS NOT NULL" },
];

function newWhereRow() {
  return { logic: "AND", col: "", op: "=", val: "", raw: false };
}

function renderWhere(listId, arrRefName) {
  const list = $(listId);
  list.innerHTML = "";

  const arr = state[arrRefName];
  if (!arr.length) {
    list.innerHTML = `<div class="muted">No conditions.</div>`;
    return;
  }

  arr.forEach((row, idx) => {
    const wrap = document.createElement("div");
    wrap.className = "where-row";

    // logic (skip for first row visual; still stored)
    const logic = document.createElement("select");
    logic.className = "select logic";
    ["AND","OR"].forEach(v => {
      const o = document.createElement("option");
      o.value = v; o.textContent = v;
      if (row.logic === v) o.selected = true;
      logic.appendChild(o);
    });
    logic.disabled = (idx === 0);
    logic.addEventListener("change", () => row.logic = logic.value);

    // column
    const col = document.createElement("select");
    col.className = "select grow";
    col.innerHTML = `<option value="" ${row.col ? "" : "selected"}>(column)</option>`;
    const table = state.selectedTable;
    const cols = (table && state.schema[table]) ? state.schema[table] : [];
    cols.forEach(c => {
      const o = document.createElement("option");
      o.value = c; o.textContent = c;
      if (row.col === c) o.selected = true;
      col.appendChild(o);
    });
    col.addEventListener("change", () => row.col = col.value);

    // operator
    const op = document.createElement("select");
    op.className = "select";
    OPS.forEach(oDef => {
      const o = document.createElement("option");
      o.value = oDef.v; o.textContent = oDef.t;
      if (row.op === oDef.v) o.selected = true;
      op.appendChild(o);
    });
    op.addEventListener("change", () => {
      row.op = op.value;
      renderWhere(listId, arrRefName); // rerender to toggle value field
    });

    // value
    const val = document.createElement("input");
    val.className = "input";
    val.type = "text";
    val.placeholder = (row.op === "IN") ? "e.g. 1,2,3 or 'a','b'" :
                      (row.op === "BETWEEN") ? "e.g. 10..20" :
                      (row.op.includes("NULL")) ? "(no value)" :
                      "e.g. 123 or 'text'";
    val.value = row.val || "";
    val.disabled = row.op.includes("NULL");
    val.addEventListener("input", () => row.val = val.value);

    // raw toggle
    const raw = document.createElement("label");
    raw.style.display = "inline-flex";
    raw.style.alignItems = "center";
    raw.style.gap = "6px";
    raw.className = "small muted";
    raw.innerHTML = `<input type="checkbox" ${row.raw ? "checked" : ""} /> raw`;
    raw.querySelector("input").addEventListener("change", (e) => row.raw = e.target.checked);

    // remove
    const rm = document.createElement("button");
    rm.className = "btn ghost";
    rm.type = "button";
    rm.textContent = "✕";
    rm.addEventListener("click", () => {
      arr.splice(idx, 1);
      renderWhere(listId, arrRefName);
    });

    wrap.appendChild(logic);
    wrap.appendChild(col);
    wrap.appendChild(op);
    wrap.appendChild(val);
    wrap.appendChild(raw);
    wrap.appendChild(rm);

    list.appendChild(wrap);
  });
}

/* -------------------------
   Key/Value lists (INSERT/UPDATE SET)
-------------------------- */
function newKVRow() {
  return { col: "", val: "", raw: false };
}

function renderKV(listId, arrRefName) {
  const list = $(listId);
  list.innerHTML = "";
  const arr = state[arrRefName];

  if (!arr.length) {
    list.innerHTML = `<div class="muted">No rows.</div>`;
    return;
  }

  const table = state.selectedTable;
  const cols = (table && state.schema[table]) ? state.schema[table] : [];

  arr.forEach((row, idx) => {
    const wrap = document.createElement("div");
    wrap.className = "kv-row";

    const col = document.createElement("select");
    col.className = "select grow";
    col.innerHTML = `<option value="" ${row.col ? "" : "selected"}>(column)</option>`;
    cols.forEach(c => {
      const o = document.createElement("option");
      o.value = c; o.textContent = c;
      if (row.col === c) o.selected = true;
      col.appendChild(o);
    });
    col.addEventListener("change", () => row.col = col.value);

    const val = document.createElement("input");
    val.className = "input";
    val.type = "text";
    val.placeholder = "e.g. 123 or 'text' (or mark raw)";
    val.value = row.val || "";
    val.addEventListener("input", () => row.val = val.value);

    const raw = document.createElement("label");
    raw.style.display = "inline-flex";
    raw.style.alignItems = "center";
    raw.style.gap = "6px";
    raw.className = "small muted";
    raw.innerHTML = `<input type="checkbox" ${row.raw ? "checked" : ""} /> raw`;
    raw.querySelector("input").addEventListener("change", (e) => row.raw = e.target.checked);

    const rm = document.createElement("button");
    rm.className = "btn ghost";
    rm.type = "button";
    rm.textContent = "✕";
    rm.addEventListener("click", () => {
      arr.splice(idx, 1);
      renderKV(listId, arrRefName);
    });

    wrap.appendChild(col);
    wrap.appendChild(val);
    wrap.appendChild(raw);
    wrap.appendChild(rm);

    list.appendChild(wrap);
  });
}

/* -------------------------
   SQL generation
-------------------------- */
function quoteIdent(dialect, ident) {
  if (!ident) return ident;
  switch (dialect) {
    case "mysql": return `\`${ident.replace(/`/g, "``")}\``;
    case "postgres": return `"${ident.replace(/"/g, '""')}"`;
    case "sqlite": return `"${ident.replace(/"/g, '""')}"`;
    case "sqlserver":
    default: return `[${ident.replace(/\]/g, "]]")}]`;
  }
}

function isNumericLike(s) {
  return /^-?\d+(\.\d+)?$/.test(String(s).trim());
}

/**
 * If raw is true, return as-is.
 * Otherwise:
 * - if empty -> '' (empty string)
 * - if numeric -> numeric (no quotes)
 * - if starts with ' or " -> keep (assume user already quoted)
 * - else -> single quote, escape single quotes
 */
function quoteValue(val, raw) {
  if (raw) return String(val ?? "");
  const s = String(val ?? "");
  if (s === "") return "''";
  if (isNumericLike(s)) return s;
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) return s;
  return `'${s.replace(/'/g, "''")}'`;
}

function buildWhere(dialect, arr) {
  const parts = [];
  for (let i=0; i<arr.length; i++) {
    const r = arr[i];
    if (!r.col || !r.op) continue;
    const logic = (i === 0) ? "" : ` ${r.logic || "AND"} `;
    const col = quoteIdent(dialect, r.col);
    const op = r.op;

    if (op === "IS NULL" || op === "IS NOT NULL") {
      parts.push(`${logic}${col} ${op}`);
      continue;
    }

    if (op === "IN") {
      const rawList = String(r.val ?? "").trim();
      // If user already typed "(...)" keep; else wrap
      let inside = rawList;
      if (inside.startsWith("(") && inside.endsWith(")")) inside = inside.slice(1, -1);
      const items = inside.split(",").map(x => x.trim()).filter(Boolean);
      const q = items.map(x => quoteValue(x, r.raw)).join(", ");
      parts.push(`${logic}${col} IN (${q})`);
      continue;
    }

    if (op === "BETWEEN") {
      const s = String(r.val ?? "");
      const match = s.split("..");
      const a = match[0]?.trim() ?? "";
      const b = match[1]?.trim() ?? "";
      parts.push(`${logic}${col} BETWEEN ${quoteValue(a, r.raw)} AND ${quoteValue(b, r.raw)}`);
      continue;
    }

    parts.push(`${logic}${col} ${op} ${quoteValue(r.val, r.raw)}`);
  }
  return parts.length ? "WHERE " + parts.join("") : "";
}

function generateSQL() {
  const type = $("queryType").value;
  const dialect = $("dialect").value;
  const table = state.selectedTable;

  if (!table) {
    return { ok: false, sql: "-- Please select a table first." };
  }

  const T = quoteIdent(dialect, table);

  if (type === "select") {
    const cols = Array.from(state.selectedCols);
    const colSql = (cols.includes("*") ? "*" : cols.map(c => quoteIdent(dialect, c)).join(", "));

    const orderCol = $("orderByCol").value;
    const orderDir = $("orderByDir").value;
    const limit = Number($("limitInput").value || 0);

    let topClause = "";
    let limitClause = "";

    if (limit > 0) {
      if (dialect === "sqlserver") topClause = `TOP (${limit}) `;
      else limitClause = `\nLIMIT ${limit}`;
    }

    const where = buildWhere(dialect, state.where);
    const order = orderCol ? `\nORDER BY ${quoteIdent(dialect, orderCol)} ${orderDir}` : "";

    const sql =
`SELECT ${topClause}${colSql}
FROM ${T}
${where ? where : ""}${order}${limitClause};`.replace(/\n{3,}/g, "\n\n").trim();

    return { ok: true, sql };
  }

  if (type === "insert") {
    const pairs = state.insertPairs.filter(p => p.col);
    if (!pairs.length) return { ok: false, sql: "-- Add at least one column/value for INSERT." };

    const cols = pairs.map(p => quoteIdent(dialect, p.col)).join(", ");
    const vals = pairs.map(p => quoteValue(p.val, p.raw)).join(", ");
    const sql =
`INSERT INTO ${T} (${cols})
VALUES (${vals});`;
    return { ok: true, sql };
  }

  if (type === "update") {
    const pairs = state.setPairs.filter(p => p.col);
    if (!pairs.length) return { ok: false, sql: "-- Add at least one SET column/value for UPDATE." };

    const sets = pairs.map(p => `${quoteIdent(dialect, p.col)} = ${quoteValue(p.val, p.raw)}`).join(", ");
    const where = buildWhere(dialect, state.whereUpdate);
    const sql =
`UPDATE ${T}
SET ${sets}
${where ? where : ""};`.replace(/\n{3,}/g, "\n\n").trim();
    return { ok: true, sql };
  }

  if (type === "delete") {
    const where = buildWhere(dialect, state.whereDelete);
    const sql =
`DELETE FROM ${T}
${where ? where : ""};`.replace(/\n{3,}/g, "\n\n").trim();
    return { ok: true, sql };
  }

  return { ok: false, sql: "-- Unsupported query type." };
}

/* -------------------------
   History
-------------------------- */
function loadHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.history);
    if (!raw) return;
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) state.history = arr.slice(0, 50);
  } catch {}
}

function saveHistory() {
  localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(state.history.slice(0, 50)));
}

function addToHistory(sql) {
  const item = { ts: nowStamp(), sql };
  state.history.unshift(item);
  state.history = state.history.slice(0, 50);
  saveHistory();
  renderHistory();
}

function renderHistory() {
  const list = $("historyList");
  list.innerHTML = "";

  if (!state.history.length) {
    list.innerHTML = `<div class="muted">No history yet.</div>`;
    return;
  }

  state.history.forEach((h, idx) => {
    const wrap = document.createElement("div");
    wrap.className = "history-item";
    wrap.innerHTML = `
      <div class="meta">
        <span>${escapeHtml(h.ts)}</span>
        <span style="display:flex; gap:8px;">
          <button class="btn" type="button" data-act="use" data-idx="${idx}">Use</button>
          <button class="btn ghost" type="button" data-act="copy" data-idx="${idx}">Copy</button>
          <button class="btn ghost" type="button" data-act="del" data-idx="${idx}">Remove</button>
        </span>
      </div>
      <pre>${escapeHtml(h.sql)}</pre>
    `;
    wrap.addEventListener("click", async (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      const act = btn.getAttribute("data-act");
      const i = Number(btn.getAttribute("data-idx"));
      const item = state.history[i];
      if (!item) return;

      if (act === "copy") {
        await copyText(item.sql);
      } else if (act === "use") {
        $("sqlOutput").textContent = item.sql;
        $("genStatus").textContent = "Loaded from history.";
      } else if (act === "del") {
        state.history.splice(i, 1);
        saveHistory();
        renderHistory();
      }
    });

    list.appendChild(wrap);
  });
}

/* -------------------------
   UI wiring
-------------------------- */
function setSchemaStatus(msg) {
  $("schemaStatus").textContent = msg;
}
function setGenStatus(msg) {
  $("genStatus").textContent = msg;
}

function showOptions(type) {
  $("selectOptions").classList.toggle("hidden", type !== "select");
  $("insertOptions").classList.toggle("hidden", type !== "insert");
  $("updateOptions").classList.toggle("hidden", type !== "update");
  $("deleteOptions").classList.toggle("hidden", type !== "delete");
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    setGenStatus("Copied to clipboard ✅");
  } catch {
    // fallback
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    setGenStatus("Copied ✅ (fallback)");
  }
}

function downloadFile(filename, content) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function loadSampleDDL() {
  return `-- Sample schema (SQL Server style)
CREATE TABLE Customers (
  CustomerID INT PRIMARY KEY,
  FullName NVARCHAR(100) NOT NULL,
  Phone NVARCHAR(30),
  City NVARCHAR(80),
  CreatedAt DATETIME
);

CREATE TABLE Orders (
  OrderID INT PRIMARY KEY,
  CustomerID INT NOT NULL,
  OrderDate DATETIME NOT NULL,
  Total DECIMAL(10,2) NOT NULL,
  Status NVARCHAR(30),
  CONSTRAINT FK_Orders_Customers FOREIGN KEY (CustomerID) REFERENCES Customers(CustomerID)
);
`;
}

function persistDDL() {
  localStorage.setItem(STORAGE_KEYS.ddl, $("ddlInput").value || "");
}

function loadPersistedDDL() {
  const ddl = localStorage.getItem(STORAGE_KEYS.ddl);
  if (ddl) $("ddlInput").value = ddl;
}

function persistSchema() {
  localStorage.setItem(STORAGE_KEYS.schema, JSON.stringify(state.schema));
}

function loadPersistedSchema() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.schema);
    if (!raw) return;
    const obj = JSON.parse(raw);
    if (obj && typeof obj === "object") state.schema = obj;
  } catch {}
}

/* -------------------------
   Init
-------------------------- */
function init() {
  loadTheme();
  $("year").textContent = String(new Date().getFullYear());

  // Restore ddl/schema/history
  loadPersistedDDL();
  loadPersistedSchema();
  loadHistory();

  // Render any restored schema
  renderTablesPanel();
  fillTableSelect();
  renderHistory();

  // Buttons
  $("btnTheme").addEventListener("click", toggleTheme);

  $("btnLoadSample").addEventListener("click", () => {
    $("ddlInput").value = loadSampleDDL();
    persistDDL();
    setSchemaStatus("Sample loaded. Click 'Parse schema'.");
  });

  $("btnClearAll").addEventListener("click", () => {
    $("ddlInput").value = "";
    persistDDL();
    state.schema = {};
    state.selectedTable = "";
    setSelectedColsDefault();
    state.where = [];
    state.whereUpdate = [];
    state.whereDelete = [];
    state.insertPairs = [];
    state.setPairs = [];
    renderTablesPanel();
    fillTableSelect();
    renderColumnsMulti();
    fillOrderBy();
    renderWhere("whereList", "where");
    renderWhere("whereListUpdate", "whereUpdate");
    renderWhere("whereListDelete", "whereDelete");
    renderKV("insertList", "insertPairs");
    renderKV("setList", "setPairs");
    $("sqlOutput").textContent = "-- Your SQL will appear here";
    setSchemaStatus("Cleared.");
    setGenStatus("Ready.");
    localStorage.removeItem(STORAGE_KEYS.schema);
  });

  $("ddlInput").addEventListener("input", persistDDL);

  $("btnParse").addEventListener("click", () => {
    const ddl = $("ddlInput").value || "";
    const schema = parseDDL(ddl);
    state.schema = schema;
    persistSchema();

    const tables = Object.keys(schema);
    if (!tables.length) {
      setSchemaStatus("No tables detected. Check your DDL format.");
    } else {
      setSchemaStatus(`Parsed ${tables.length} table(s).`);
    }

    renderTablesPanel();
    fillTableSelect();

    // reset selections
    state.selectedTable = "";
    setSelectedColsDefault();
    renderColumnsMulti();
    fillOrderBy();
    resetBuildersForNewTable();
  });

  $("queryType").addEventListener("change", () => {
    const type = $("queryType").value;
    showOptions(type);
    setGenStatus("Ready.");
  });

  $("tableSelect").addEventListener("change", () => {
    state.selectedTable = $("tableSelect").value;
    setSelectedColsDefault();

    resetBuildersForNewTable();
    renderColumnsMulti();
    fillOrderBy();
    setGenStatus("Table selected.");
  });

  // WHERE buttons
  $("btnAddWhere").addEventListener("click", () => {
    state.where.push(newWhereRow());
    renderWhere("whereList", "where");
  });
  $("btnClearWhere").addEventListener("click", () => {
    state.where = [];
    renderWhere("whereList", "where");
  });

  $("btnAddWhereUpdate").addEventListener("click", () => {
    state.whereUpdate.push(newWhereRow());
    renderWhere("whereListUpdate", "whereUpdate");
  });
  $("btnClearWhereUpdate").addEventListener("click", () => {
    state.whereUpdate = [];
    renderWhere("whereListUpdate", "whereUpdate");
  });

  $("btnAddWhereDelete").addEventListener("click", () => {
    state.whereDelete.push(newWhereRow());
    renderWhere("whereListDelete", "whereDelete");
  });
  $("btnClearWhereDelete").addEventListener("click", () => {
    state.whereDelete = [];
    renderWhere("whereListDelete", "whereDelete");
  });

  // INSERT/SET buttons
  $("btnAddInsert").addEventListener("click", () => {
    state.insertPairs.push(newKVRow());
    renderKV("insertList", "insertPairs");
  });
  $("btnClearInsert").addEventListener("click", () => {
    state.insertPairs = [];
    renderKV("insertList", "insertPairs");
  });

  $("btnAddSet").addEventListener("click", () => {
    state.setPairs.push(newKVRow());
    renderKV("setList", "setPairs");
  });
  $("btnClearSet").addEventListener("click", () => {
    state.setPairs = [];
    renderKV("setList", "setPairs");
  });

  // Generate / Copy / Save
  $("btnGenerate").addEventListener("click", () => {
    const res = generateSQL();
    $("sqlOutput").textContent = res.sql;
    setGenStatus(res.ok ? "Generated ✅" : "Fix inputs (see message).");
    if (res.ok) addToHistory(res.sql);
  });

  $("btnCopy").addEventListener("click", async () => {
    await copyText($("sqlOutput").textContent || "");
  });

  $("btnSave").addEventListener("click", () => {
    const sql = $("sqlOutput").textContent || "";
    const name = `query_${new Date().toISOString().slice(0,19).replace(/[:T]/g,'-')}.sql`;
    downloadFile(name, sql);
    setGenStatus("Downloaded ✅");
  });

  $("btnClearHistory").addEventListener("click", () => {
    state.history = [];
    saveHistory();
    renderHistory();
    setGenStatus("History cleared.");
  });

  // First-time render builders
  showOptions($("queryType").value);
  renderColumnsMulti();
  fillOrderBy();
  renderWhere("whereList", "where");
  renderWhere("whereListUpdate", "whereUpdate");
  renderWhere("whereListDelete", "whereDelete");
  renderKV("insertList", "insertPairs");
  renderKV("setList", "setPairs");
}

function resetBuildersForNewTable() {
  // Reset WHERE/INSERT/UPDATE builders because columns depend on table
  state.where = [];
  state.whereUpdate = [];
  state.whereDelete = [];
  state.insertPairs = [];
  state.setPairs = [];
  renderWhere("whereList", "where");
  renderWhere("whereListUpdate", "whereUpdate");
  renderWhere("whereListDelete", "whereDelete");
  renderKV("insertList", "insertPairs");
  renderKV("setList", "setPairs");
}

/* Run */
document.addEventListener("DOMContentLoaded", init);
