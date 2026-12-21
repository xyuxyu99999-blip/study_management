const STORAGE_KEY = "study-management-data-v1";
const SETTINGS_KEY = "study-management-settings-v1";
const WEEKDAYS = ["月", "火", "水", "木", "金", "土", "日"];
const TODO_TYPES = {
  assignment: "課題",
  test: "テスト",
  submission: "提出物",
  review: "復習",
  other: "その他",
};
const state = {
  page: "home",
  month: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  studyPeriod: "daily",
  studyDate: new Date(),
  selectedTest: "all",
  editingTestId: null,
  editingStudyId: null,
  editingTodoId: null,
  data: loadData(),
  settings: loadSettings(),
  notificationError: "",
  checkingReminders: false,
};

function createId() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}

function normalizeRecords(records) {
  const now = new Date().toISOString();
  return records.map((record) => ({
    ...record,
    id: record.id || createId(),
    createdAt: record.createdAt || now,
    updatedAt: record.updatedAt || now,
    deletedAt: record.deletedAt || null,
  }));
}

function loadData() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return {
      testResults: normalizeRecords(Array.isArray(stored.testResults) ? stored.testResults : []),
      studyRecords: normalizeRecords(Array.isArray(stored.studyRecords) ? stored.studyRecords : []),
      todos: normalizeRecords(Array.isArray(stored.todos) ? stored.todos : []).map((todo) => ({
        ...todo,
        type: Object.hasOwn(TODO_TYPES, todo.type) ? todo.type : "other",
      })),
    };
  } catch {
    return { testResults: [], studyRecords: [], todos: [] };
  }
}

function loadSettings() {
  const defaults = {
    theme: "light",
    notificationsEnabled: false,
    notificationTiming: ["0", "1"],
    notifiedReminders: [],
  };
  const activeTheme = ["light", "dark"].includes(document.documentElement.dataset.theme)
    ? document.documentElement.dataset.theme
    : defaults.theme;

  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    const storedTheme = ["light", "dark"].includes(stored.theme) ? stored.theme : null;
    const resolvedTheme = activeTheme !== defaults.theme || storedTheme === null ? activeTheme : storedTheme;
    const rawTiming = Array.isArray(stored.notificationTiming)
      ? stored.notificationTiming
      : [stored.notificationTiming].filter((value) => value !== undefined && value !== null);
    const notificationTiming = [...new Set(rawTiming.map((value) => String(value)).filter((value) => ["0", "1", "2", "3"].includes(value)))].sort((left, right) => Number(left) - Number(right));

    return {
      ...defaults,
      theme: resolvedTheme,
      notificationsEnabled: stored.notificationsEnabled === true,
      notificationTiming: notificationTiming.length > 0 ? notificationTiming : defaults.notificationTiming,
      notifiedReminders: Array.isArray(stored.notifiedReminders)
        ? stored.notifiedReminders.filter((item) => typeof item === "string")
        : [],
    };
  } catch {
    return { ...defaults, theme: activeTheme };
  }
}

function saveData() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.data));
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
}

function applyTheme() {
  const resolvedTheme = ["light", "dark"].includes(state.settings.theme)
    ? state.settings.theme
    : "light";
  state.settings.theme = resolvedTheme;
  document.documentElement.dataset.theme = resolvedTheme;
}

function activeRecords(collection) {
  return state.data[collection].filter((record) => !record.deletedAt);
}

function calculateDeviation(record, records) {
  const score = Number(record.score);
  if (!Number.isFinite(score)) return null;

  const participants = record.participantCount === null || record.participantCount === undefined || record.participantCount === ""
    ? null
    : Number(record.participantCount);
  const rank = record.rank === null || record.rank === undefined || record.rank === ""
    ? null
    : Number(record.rank);
  if (
    participants !== null &&
    rank !== null &&
    Number.isInteger(participants) &&
    Number.isInteger(rank) &&
    participants >= 1 &&
    rank >= 1 &&
    rank <= participants
  ) {
    const percentile = (participants - rank + 0.5) / participants;
    const zScore = inverseNormalCdf(percentile);
    return 50 + (10 * zScore);
  }

  const exam = String(record.exam || "").trim();
  const subject = String(record.subject || "").trim();
  const scores = records
    .filter((item) =>
      String(item.exam || "").trim() === exam &&
      String(item.subject || "").trim() === subject
    )
    .map((item) => Number(item.score))
    .filter(Number.isFinite);

  if (scores.length >= 2) {
    const mean = scores.reduce((sum, value) => sum + value, 0) / scores.length;
    const variance = scores.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / scores.length;
    const standardDeviation = Math.sqrt(variance);
    return standardDeviation === 0 ? 50 : 50 + (10 * (score - mean) / standardDeviation);
  }

  const averageScore = record.averageScore === null || record.averageScore === undefined || record.averageScore === ""
    ? null
    : Number(record.averageScore);
  const fullScore = record.fullScore === null || record.fullScore === undefined || record.fullScore === ""
    ? null
    : Number(record.fullScore);
  if (
    averageScore !== null &&
    fullScore !== null &&
    Number.isFinite(averageScore) &&
    Number.isFinite(fullScore) &&
    averageScore >= 0 &&
    fullScore > averageScore
  ) {
    return 50 + (10 * (score - averageScore) / (fullScore - averageScore));
  }
  return null;
}

function formatDeviation(value) {
  return Number.isFinite(value) ? value.toFixed(1) : "--";
}

function inverseNormalCdf(probability) {
  if (!Number.isFinite(probability) || probability <= 0 || probability >= 1) return null;
  const normalCdf = (value) => {
    const sign = value < 0 ? -1 : 1;
    const x = Math.abs(value) / Math.sqrt(2);
    const coefficients = [1, 0.3275911];
    const t = 1 / (1 + coefficients[1] * x);
    const approximation =
      1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t *
      Math.exp(-x * x);
    return 0.5 * (1 + sign * approximation);
  };

  let low = -8;
  let high = 8;
  for (let index = 0; index < 80; index += 1) {
    const middle = (low + high) / 2;
    if (normalCdf(middle) < probability) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function formatDate(dateString, withWeekday = false) {
  if (!dateString) return "";
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(date.getTime())) return dateString;
  const formatted = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return withWeekday
    ? `${formatted}（${new Intl.DateTimeFormat("ja-JP", { weekday: "long", timeZone: "UTC" }).format(date)}）`
    : formatted;
}

function setPage(page) {
  state.page = page;
  document.querySelectorAll("[data-screen]").forEach((screen) => {
    screen.hidden = screen.dataset.screen !== page;
  });
  document.querySelectorAll("[data-page]").forEach((button) => {
    const selected = button.dataset.page === page;
    button.classList.toggle("is-active", selected);
    button.setAttribute("aria-current", selected ? "page" : "false");
  });
  renderPage();
}

function renderPage() {
  if (state.page === "home") renderHome();
  if (state.page === "tests") renderTests();
  if (state.page === "study") renderStudy();
  if (state.page === "todos") renderTodos();
  if (state.page === "calendar") renderCalendar();
  if (state.page === "settings") renderSettings();
}

function renderHome() {
  const tests = activeRecords("testResults");
  const todos = activeRecords("todos");
  const scores = tests.map((record) => Number(record.score)).filter(Number.isFinite);
  const upcoming = todos
    .filter((todo) => todo.dueDate && !todo.done)
    .sort((left, right) => left.dueDate.localeCompare(right.dueDate))
    .slice(0, 4);

  document.querySelector("#home-metrics").innerHTML = `
    <div class="metric"><span>登録タスク</span><strong>${todos.filter((todo) => !todo.done).length}</strong></div>
    <div class="metric"><span>テスト記録</span><strong>${tests.length}</strong></div>
    <div class="metric"><span>平均点</span><strong>${scores.length ? `${(scores.reduce((sum, score) => sum + score, 0) / scores.length).toFixed(1)}<small>点</small>` : "--"}</strong></div>`;
  document.querySelector("#home-upcoming").innerHTML = upcoming.length
    ? upcoming.map((todo) => `<li><time>${formatDate(todo.dueDate, true)}</time><span>${escapeHtml(todo.task)}${todo.scope ? `<small class="upcoming-scope">範囲：${escapeHtml(todo.scope)}</small>` : ""}</span></li>`).join("")
    : '<li class="empty-state">期限のある未完了タスクはありません。</li>';
}

function renderTests() {
  const tests = activeRecords("testResults").sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const filter = document.querySelector("#test-filter");
  const selected = state.selectedTest;
  const testNames = [...new Set(tests.map((record) => record.exam).filter(Boolean))];
  filter.innerHTML = '<option value="all">すべてのテスト</option>' + testNames
    .map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("");
  filter.value = testNames.includes(selected) ? selected : "all";
  state.selectedTest = filter.value;

  const visibleTests = state.selectedTest === "all"
    ? tests
    : tests.filter((record) => record.exam === state.selectedTest);
  const scores = visibleTests.map((record) => Number(record.score)).filter(Number.isFinite);
  document.querySelector("#test-count").textContent = `${visibleTests.length}件`;
  document.querySelector("#test-average-label").textContent = state.selectedTest === "all"
    ? "平均点"
    : `${state.selectedTest}の平均点`;
  document.querySelector("#test-average").textContent = scores.length
    ? `${(scores.reduce((sum, score) => sum + score, 0) / scores.length).toFixed(1)}点`
    : "--";
  document.querySelector("#test-high").textContent = scores.length ? `${Math.max(...scores)}点` : "--";
  const deviationValues = visibleTests
    .map((record) => calculateDeviation(record, visibleTests))
    .filter(Number.isFinite);
  document.querySelector("#test-deviation-average").textContent = deviationValues.length
    ? `${(deviationValues.reduce((sum, value) => sum + value, 0) / deviationValues.length).toFixed(1)}`
    : "--";

  document.querySelector("#test-results").innerHTML = visibleTests.length
    ? visibleTests.map((record) => `
      <tr>
        ${state.editingTestId === record.id
          ? `<td><input class="record-edit-input test-text-cell" type="text" name="exam" value="${escapeHtml(record.exam)}" form="edit-test-${escapeHtml(record.id)}" aria-label="テスト名"></td>
             <td><input class="record-edit-input test-text-cell" type="text" name="subject" value="${escapeHtml(record.subject)}" form="edit-test-${escapeHtml(record.id)}" required aria-label="教科"></td>
             <td><input class="record-edit-input test-score-cell" type="number" name="score" min="0" max="100" step="1" value="${escapeHtml(record.score)}" form="edit-test-${escapeHtml(record.id)}" required aria-label="点数"></td>
             <td><input class="record-edit-input" type="number" name="averageScore" min="0" max="1000" step="0.1" value="${escapeHtml(record.averageScore ?? "")}" form="edit-test-${escapeHtml(record.id)}" aria-label="平均点"></td>
             <td><input class="record-edit-input" type="number" name="fullScore" min="1" max="1000" step="1" value="${escapeHtml(record.fullScore ?? "")}" form="edit-test-${escapeHtml(record.id)}" aria-label="満点"></td>
             <td><input class="record-edit-input" type="number" name="participantCount" min="1" max="100000" step="1" value="${escapeHtml(record.participantCount ?? "")}" form="edit-test-${escapeHtml(record.id)}" aria-label="受験者数"></td>
             <td><input class="record-edit-input" type="number" name="rank" min="1" max="100000" step="1" value="${escapeHtml(record.rank ?? "")}" form="edit-test-${escapeHtml(record.id)}" aria-label="順位"></td>
             <td class="test-deviation-cell">${formatDeviation(calculateDeviation(record, visibleTests))}</td>
             <td><form id="edit-test-${escapeHtml(record.id)}" data-edit-test-form data-record-id="${escapeHtml(record.id)}" class="record-edit-actions">
               <button class="icon-button" type="submit">保存</button>
               <button class="icon-button" type="button" data-cancel-test-edit="${escapeHtml(record.id)}">取消</button>
             </form></td>`
          : `<td>${escapeHtml(record.exam)}</td>
             <td>${escapeHtml(record.subject)}</td>
             <td class="test-score-cell">${escapeHtml(record.score)}<small>点</small></td>
             <td>${escapeHtml(record.averageScore ?? "—")}</td>
             <td>${escapeHtml(record.fullScore ?? "—")}</td>
             <td>${escapeHtml(record.participantCount ?? "—")}</td>
             <td>${escapeHtml(record.rank ?? "—")}</td>
             <td class="test-deviation-cell">${formatDeviation(calculateDeviation(record, visibleTests))}</td>
             <td><button class="icon-button record-edit-button" type="button" data-edit-test="${escapeHtml(record.id)}" aria-label="記録を編集">編集</button>
                 <button class="icon-button" type="button" data-delete-test="${escapeHtml(record.id)}" aria-label="記録を削除">削除</button></td>`}
      </tr>`).join("")
    : '<tr><td colspan="9" class="empty-state">テスト記録はまだありません。</td></tr>';
}

function dateKey(year, month, day) {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isValidDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function formatStudyDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours && remainingMinutes) return `${hours}時間${remainingMinutes}分`;
  if (hours) return `${hours}時間`;
  return `${remainingMinutes}分`;
}

function renderStudy() {
  const year = state.studyDate.getFullYear();
  const month = state.studyDate.getMonth();
  let title;
  let buckets;

  if (state.studyPeriod === "daily") {
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    title = `${year}年${month + 1}月`;
    buckets = Array.from({ length: daysInMonth }, (_, index) => {
      const day = index + 1;
      const key = dateKey(year, month, day);
      return { key, label: String(day), title: `${month + 1}月${day}日` };
    });
  } else if (state.studyPeriod === "monthly") {
    title = `${year}年`;
    buckets = Array.from({ length: 12 }, (_, index) => ({
      key: `${year}-${String(index + 1).padStart(2, "0")}`,
      label: `${index + 1}月`,
      title: `${year}年${index + 1}月`,
    }));
  } else {
    const decadeStart = Math.floor(year / 10) * 10;
    title = `${decadeStart}年〜${decadeStart + 9}年`;
    buckets = Array.from({ length: 10 }, (_, index) => {
      const bucketYear = decadeStart + index;
      return { key: String(bucketYear), label: String(bucketYear), title: `${bucketYear}年` };
    });
  }

  const totals = new Map(buckets.map((bucket) => [bucket.key, 0]));
  const records = activeRecords("studyRecords").filter((record) =>
    isValidDateKey(record.date || "") && Number.isInteger(Number(record.minutes)) && Number(record.minutes) > 0
  );
  records.forEach((record) => {
    const [recordYear, recordMonth] = record.date.split("-").map(Number);
    const key = state.studyPeriod === "daily"
      ? record.date
      : state.studyPeriod === "monthly"
        ? `${recordYear}-${String(recordMonth).padStart(2, "0")}`
        : String(recordYear);
    if (totals.has(key)) totals.set(key, totals.get(key) + Number(record.minutes));
  });

  const maxMinutes = Math.max(0, ...totals.values());
  const totalMinutes = [...totals.values()].reduce((sum, minutes) => sum + minutes, 0);
  const periodEntries = records.filter((record) => {
    const [recordYear, recordMonth] = record.date.split("-").map(Number);
    if (state.studyPeriod === "daily") return recordYear === year && recordMonth === month + 1;
    if (state.studyPeriod === "monthly") return recordYear === year;
    return Math.floor(recordYear / 10) === Math.floor(year / 10);
  });
  document.querySelector("#study-chart-title").textContent = title;
  document.querySelector("#study-total-label").textContent = state.studyPeriod === "daily"
    ? "月の合計"
    : state.studyPeriod === "monthly"
      ? "年の合計"
      : "10年間の合計";
  document.querySelector("#study-total").textContent = formatStudyDuration(totalMinutes);
  document.querySelector("#study-entry-count").textContent = `${periodEntries.length}件の記録`;
  document.querySelector("#study-chart").innerHTML = buckets.map((bucket) => {
    const minutes = totals.get(bucket.key);
    const height = maxMinutes ? Math.max(2, Math.round(minutes / maxMinutes * 100)) : 0;
    return `<div class="study-bar-column" role="listitem" aria-label="${bucket.title}：${formatStudyDuration(minutes)}">
      <span class="study-bar-value">${minutes || ""}</span>
      <div class="study-bar-track"><span class="study-bar" style="height:${height}%"></span></div>
      <span class="study-bar-label">${bucket.label}</span>
    </div>`;
  }).join("");
  document.querySelector("#study-chart").dataset.period = state.studyPeriod;

  const recentRecords = records.sort((left, right) =>
    right.date.localeCompare(left.date) || right.createdAt.localeCompare(left.createdAt)
  );
  document.querySelector("#study-results").innerHTML = recentRecords.length
    ? recentRecords.map((record) => `
      <tr>
        ${state.editingStudyId === record.id
          ? `<td><input class="record-edit-input study-date-cell" type="date" name="date" value="${escapeHtml(record.date)}" form="edit-study-${escapeHtml(record.id)}" required aria-label="日付"></td>
             <td><input class="record-edit-input test-text-cell" type="text" name="subject" value="${escapeHtml(record.subject || "")}" form="edit-study-${escapeHtml(record.id)}" aria-label="教科・内容"></td>
             <td><input class="record-edit-input study-duration-cell" type="number" name="minutes" min="1" max="1440" step="1" value="${escapeHtml(record.minutes)}" form="edit-study-${escapeHtml(record.id)}" required aria-label="勉強時間（分）"></td>
             <td><form id="edit-study-${escapeHtml(record.id)}" data-edit-study-form data-record-id="${escapeHtml(record.id)}" class="record-edit-actions">
               <button class="icon-button" type="submit">保存</button>
               <button class="icon-button" type="button" data-cancel-study-edit="${escapeHtml(record.id)}">取消</button>
             </form></td>`
          : `<td>${formatDate(record.date)}</td>
             <td>${escapeHtml(record.subject || "—")}</td>
             <td class="study-duration-cell">${formatStudyDuration(Number(record.minutes))}</td>
             <td><button class="icon-button record-edit-button" type="button" data-edit-study="${escapeHtml(record.id)}" aria-label="勉強時間を編集">編集</button>
                 <button class="icon-button" type="button" data-delete-study="${escapeHtml(record.id)}" aria-label="勉強時間の記録を削除">削除</button></td>`}
      </tr>`).join("")
    : '<tr><td colspan="4" class="empty-state">勉強時間の記録はまだありません。</td></tr>';
}

function renderTodos() {
  const todos = activeRecords("todos");
  const renderList = (records, emptyText) => records.length
    ? records.map((todo) => `
      <li class="todo-row ${todo.done ? "is-done" : ""}">
        <label class="todo-check"><input type="checkbox" data-toggle-todo="${escapeHtml(todo.id)}" ${todo.done ? "checked" : ""}><span class="checkmark" aria-hidden="true"></span></label>
        ${state.editingTodoId === todo.id
          ? `<form class="todo-edit-form" data-edit-todo-form data-todo-id="${escapeHtml(todo.id)}">
              <label>タスク<input name="task" type="text" value="${escapeHtml(todo.task)}" required></label>
              <label>種類<select name="type">
                ${Object.entries(TODO_TYPES).map(([value, label]) => `<option value="${value}" ${todo.type === value ? "selected" : ""}>${label}</option>`).join("")}
              </select></label>
              <label>範囲<input name="scope" type="text" value="${escapeHtml(todo.scope || "")}"></label>
              <label>期限<input name="dueDate" type="date" value="${escapeHtml(todo.dueDate || "")}"></label>
              <div class="todo-edit-actions">
                <button class="primary-button" type="submit">保存</button>
                <button class="secondary-button" type="button" data-cancel-todo-edit="${escapeHtml(todo.id)}">キャンセル</button>
              </div>
            </form>`
          : `<div class="todo-copy"><strong>${escapeHtml(todo.task)}</strong><span class="todo-type-badge todo-type-${escapeHtml(todo.type)}">${escapeHtml(TODO_TYPES[todo.type] || TODO_TYPES.other)}</span>${todo.scope ? `<span class="todo-scope">範囲：${escapeHtml(todo.scope)}</span>` : ""}${todo.dueDate ? `<time>${formatDate(todo.dueDate, true)}</time>` : ""}</div>
            <div class="todo-actions">
              <button class="icon-button todo-edit-button" type="button" data-edit-todo="${escapeHtml(todo.id)}" aria-label="タスクを編集">編集</button>
              <button class="icon-button" type="button" data-delete-todo="${escapeHtml(todo.id)}" aria-label="タスクを削除">削除</button>
            </div>`}
      </li>`).join("")
    : `<li class="empty-state">${emptyText}</li>`;

  document.querySelector("#todo-open").innerHTML = renderList(
    todos.filter((todo) => !todo.done), "未完了のタスクはありません。"
  );
  document.querySelector("#todo-done").innerHTML = renderList(
    todos.filter((todo) => todo.done), "完了したタスクはありません。"
  );
}

function renderCalendar() {
  const year = state.month.getFullYear();
  const month = state.month.getMonth();
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  document.querySelector("#calendar-title").textContent = `${year}年${month + 1}月`;

  const tasksByDate = new Map();
  activeRecords("todos").forEach((todo) => {
    if (!todo.dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(todo.dueDate)) return;
    const dayTasks = tasksByDate.get(todo.dueDate) || [];
    dayTasks.push(todo);
    tasksByDate.set(todo.dueDate, dayTasks);
  });

  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cellCount = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
  const days = Array.from({ length: cellCount }, (_, index) => {
    const dayNumber = index - firstWeekday + 1;
    const dayDate = new Date(year, month, dayNumber);
    const inMonth = dayNumber > 0 && dayNumber <= daysInMonth;
    const dateKey = `${dayDate.getFullYear()}-${String(dayDate.getMonth() + 1).padStart(2, "0")}-${String(dayDate.getDate()).padStart(2, "0")}`;
    const isToday = dateKey === todayKey;
    const weekend = dayDate.getDay() === 6 ? "saturday" : dayDate.getDay() === 0 ? "sunday" : "";
    const entries = (tasksByDate.get(dateKey) || []).map((todo) => `
      <span class="calendar-task todo-type-${escapeHtml(todo.type)} ${todo.done ? "is-done" : ""}">${todo.done ? "✓ " : ""}${escapeHtml(todo.task)}${todo.scope ? `<small>範囲：${escapeHtml(todo.scope)}</small>` : ""}</span>`).join("");
    return `<div class="calendar-day ${inMonth ? "" : "outside-month"} ${weekend} ${isToday ? "is-today" : ""}" role="gridcell"${isToday ? ' aria-current="date"' : ""}>
      <span class="calendar-date${isToday ? " is-today" : ""}"><span class="calendar-date-number">${dayDate.getDate()}</span></span>${entries}
    </div>`;
  }).join("");

  document.querySelector("#calendar-grid").innerHTML = `
    ${WEEKDAYS.map((weekday, index) => `<div class="weekday ${index === 5 ? "saturday" : index === 6 ? "sunday" : ""}" role="columnheader">${weekday}</div>`).join("")}
    ${days}`;
}

function renderSettings() {
  const themeSelect = document.querySelector("#theme-select");
  const effectiveTheme = ["light", "dark"].includes(document.documentElement.dataset.theme)
    ? document.documentElement.dataset.theme
    : state.settings.theme;
  state.settings.theme = effectiveTheme;
  themeSelect.value = effectiveTheme;

  document.querySelector("#settings-test-count").textContent = activeRecords("testResults").length;
  document.querySelector("#settings-study-count").textContent = activeRecords("studyRecords").length;
  document.querySelector("#settings-todo-count").textContent = activeRecords("todos").length;
  document.querySelectorAll("[data-reminder-day]").forEach((checkbox) => {
    checkbox.checked = state.settings.notificationTiming.includes(checkbox.value);
  });

  const toggle = document.querySelector("#notification-toggle");
  const status = document.querySelector("#notification-status");
  toggle.textContent = state.settings.notificationsEnabled ? "通知を停止" : "通知を有効にする";
  toggle.disabled = !("Notification" in window);
  if (!("Notification" in window)) {
    status.textContent = "このブラウザーは通知に対応していません。";
  } else if (Notification.permission === "denied") {
    status.textContent = "通知がブロックされています。ブラウザーのサイト設定から許可してください。";
  } else if (state.notificationError) {
    status.textContent = state.notificationError;
  } else if (state.settings.notificationsEnabled) {
    status.textContent = "通知はオンです。このアプリを開いている間に期限を確認します。";
  } else {
    status.textContent = Notification.permission === "granted"
      ? "通知はオフです。"
      : "有効にすると、ブラウザーが通知の許可を確認します。";
  }
}

function reminderOffsets() {
  const offsets = Array.isArray(state.settings.notificationTiming)
    ? state.settings.notificationTiming
    : [state.settings.notificationTiming];

  return [...new Set(offsets.map((value) => Number(value)).filter((value) => [0, 1, 2, 3].includes(value)))].sort((left, right) => left - right);
}

async function showReminder(todo, daysUntilDue) {
  const dueDescription = daysUntilDue === 0
    ? "期限は今日です。"
    : `期限まであと${daysUntilDue}日です。`;
  const body = [todo.task, todo.scope ? `範囲：${todo.scope}` : "", dueDescription]
    .filter(Boolean)
    .join("\n");
  const options = {
    body,
    icon: "./icon-192.png",
    tag: `todo-${todo.id}-${todo.dueDate}-${daysUntilDue}`,
    data: { url: "./" },
  };

  if ("serviceWorker" in navigator) {
    const registration = await navigator.serviceWorker.ready;
    await registration.showNotification("Study Desk(仮)：期限のお知らせ", options);
  } else {
    new Notification("Study Desk(仮)：期限のお知らせ", options);
  }
}

async function checkDueReminders() {
  if (state.checkingReminders || !state.settings.notificationsEnabled) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  state.checkingReminders = true;
  try {
    const now = new Date();
    const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const offsets = reminderOffsets();
    for (const todo of activeRecords("todos")) {
      if (todo.done || !/^\d{4}-\d{2}-\d{2}$/.test(todo.dueDate || "")) continue;
      const [year, month, day] = todo.dueDate.split("-").map(Number);
      const dueUtc = Date.UTC(year, month - 1, day);
      if (!Number.isFinite(dueUtc) || new Date(dueUtc).toISOString().slice(0, 10) !== todo.dueDate) continue;
      const daysUntilDue = Math.round((dueUtc - todayUtc) / 86400000);
      if (!offsets.includes(daysUntilDue)) continue;
      const reminderKey = `${todo.id}|${todo.dueDate}|${daysUntilDue}`;
      if (state.settings.notifiedReminders.includes(reminderKey)) continue;

      await showReminder(todo, daysUntilDue);
      state.settings.notifiedReminders.push(reminderKey);
      state.settings.notifiedReminders = state.settings.notifiedReminders.slice(-300);
      state.notificationError = "";
      saveSettings();
    }
  } catch (error) {
    console.error("期限通知を表示できませんでした。", error);
    state.notificationError = "通知を表示できませんでした。ブラウザーの通知設定を確認してください。";
    if (state.page === "settings") renderSettings();
  } finally {
    state.checkingReminders = false;
  }
}

function persistAndRender() {
  saveData();
  renderPage();
  renderHome();
  renderSettings();
  void checkDueReminders();
}

function createRecord(fields) {
  const now = new Date().toISOString();
  return { id: createId(), ...fields, createdAt: now, updatedAt: now, deletedAt: null };
}

function markDeleted(collection, id) {
  const record = state.data[collection].find((item) => item.id === id);
  if (!record) return;
  record.deletedAt = new Date().toISOString();
  record.updatedAt = record.deletedAt;
  persistAndRender();
}

function csvEscape(value) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function downloadFile(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function exportCsv(collection) {
  const records = activeRecords(collection);
  let csv;
  let filename;
  if (collection === "testResults") {
    csv = ["テスト,教科,点数,平均点,満点,受験者数,順位,偏差値", ...records.map((item) =>
      [
        item.exam,
        item.subject,
        item.score,
        item.averageScore ?? "",
        item.fullScore ?? "",
        item.participantCount ?? "",
        item.rank ?? "",
        formatDeviation(calculateDeviation(item, records)),
      ].map(csvEscape).join(",")
    )].join("\r\n");
    filename = "test_results.csv";
  } else if (collection === "studyRecords") {
    csv = ["date,subject,minutes", ...records.map((item) => [item.date, item.subject, item.minutes].map(csvEscape).join(","))].join("\r\n");
    filename = "study_time.csv";
  } else {
    csv = ["task,scope,due_date,done", ...records.map((item) => [item.task, item.scope, item.dueDate, item.done].map(csvEscape).join(","))].join("\r\n");
    filename = "todo_list.csv";
  }
  downloadFile(filename, `\uFEFF${csv}`, "text/csv;charset=utf-8");
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted && character === '"' && source[index + 1] === '"') {
      field += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      row.push(field);
      field = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field);
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }
  row.push(field);
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

async function importCsv(file, collection) {
  const rows = parseCsv(await file.text());
  if (rows.length < 2) {
    window.alert("読み込めるデータがありません。");
    return;
  }
  const headers = rows[0].map((header) => header.trim());
  const records = rows.slice(1).map((values) => Object.fromEntries(
    headers.map((header, index) => [header, values[index] ?? ""])
  ));
  const imported = records.map((record) => {
    if (collection === "testResults") {
      const score = Number(record["点数"] ?? record.score);
      const averageScore = Number(record["平均点"] ?? record.averageScore);
      const fullScore = Number(record["満点"] ?? record.fullScore);
      const participantCount = Number(record["受験者数"] ?? record.participantCount);
      const rank = Number(record["順位"] ?? record.rank);
      if (!record["教科"] && !record.subject) return null;
      return createRecord({
        exam: record["テスト"] ?? record.exam ?? "",
        subject: record["教科"] ?? record.subject ?? "",
        score: Number.isFinite(score) ? score : 0,
        averageScore: record["平均点"] !== undefined || record.averageScore !== undefined
          ? (Number.isFinite(averageScore) ? averageScore : null)
          : null,
        fullScore: record["満点"] !== undefined || record.fullScore !== undefined
          ? (Number.isFinite(fullScore) ? fullScore : null)
          : null,
        participantCount: record["受験者数"] !== undefined || record.participantCount !== undefined
          ? (Number.isInteger(participantCount) ? participantCount : null)
          : null,
        rank: record["順位"] !== undefined || record.rank !== undefined
          ? (Number.isInteger(rank) ? rank : null)
          : null,
      });
    }
    if (collection === "studyRecords") {
      const date = String(record.date || "");
      const minutes = Number(record.minutes);
      if (!isValidDateKey(date) || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return null;
      return createRecord({
        date,
        subject: String(record.subject || ""),
        minutes,
      });
    }
    const task = record.task ?? record["タスク"];
    if (!task) return null;
    return createRecord({
      task,
      scope: record.scope ?? record["範囲"] ?? "",
      dueDate: record.due_date ?? record.dueDate ?? "",
      done: ["true", "1", "yes"].includes(String(record.done).toLowerCase()),
    });
  }).filter(Boolean);

  if (!imported.length) {
    window.alert("読み込めるデータがありません。");
    return;
  }
  state.data[collection].push(...imported);
  persistAndRender();
  window.alert(`${imported.length}件を端末に取り込みました。`);
}

document.querySelectorAll("[data-page]").forEach((button) => {
  button.addEventListener("click", () => setPage(button.dataset.page));
});
document.querySelectorAll("[data-go]").forEach((button) => {
  button.addEventListener("click", () => setPage(button.dataset.go));
});

document.querySelector("#test-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const subject = String(form.get("subject") || "").trim();
  if (!subject) return;
  const averageScoreValue = String(form.get("averageScore") || "").trim();
  const fullScoreValue = String(form.get("fullScore") || "").trim();
  const participantCountValue = String(form.get("participantCount") || "").trim();
  const rankValue = String(form.get("rank") || "").trim();
  const averageScore = averageScoreValue === "" ? null : Number(averageScoreValue);
  const fullScore = fullScoreValue === "" ? null : Number(fullScoreValue);
  const participantCount = participantCountValue === "" ? null : Number(participantCountValue);
  const rank = rankValue === "" ? null : Number(rankValue);
  if (
    (participantCount !== null && (!Number.isInteger(participantCount) || participantCount < 1 || participantCount > 100000)) ||
    (rank !== null && (!Number.isInteger(rank) || rank < 1 || rank > 100000)) ||
    (participantCount !== null && rank !== null && rank > participantCount)
  ) return;
  state.data.testResults.push(createRecord({
    exam: String(form.get("exam") || "").trim(),
    subject,
    score: Number(form.get("score")),
    averageScore: Number.isFinite(averageScore) ? averageScore : null,
    fullScore: Number.isFinite(fullScore) ? fullScore : null,
    participantCount: Number.isInteger(participantCount) ? participantCount : null,
    rank: Number.isInteger(rank) ? rank : null,
  }));
  event.currentTarget.reset();
  persistAndRender();
});

document.querySelector("#test-filter").addEventListener("change", (event) => {
  state.selectedTest = event.currentTarget.value;
  renderTests();
});

const studyDateInput = document.querySelector('#study-form [name="date"]');
studyDateInput.value = dateKey(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
document.querySelector("#study-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const date = String(form.get("date") || "");
  const minutes = Number(form.get("minutes"));
  if (!isValidDateKey(date) || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return;
  state.data.studyRecords.push(createRecord({
    date,
    subject: String(form.get("subject") || "").trim(),
    minutes,
  }));
  event.currentTarget.reset();
  studyDateInput.value = dateKey(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
  persistAndRender();
});

document.querySelectorAll("[data-study-period]").forEach((button) => {
  button.addEventListener("click", () => {
    state.studyPeriod = button.dataset.studyPeriod;
    document.querySelectorAll("[data-study-period]").forEach((tab) => {
      tab.setAttribute("aria-pressed", String(tab === button));
    });
    renderStudy();
  });
});

document.querySelector("#study-previous").addEventListener("click", () => {
  const offset = state.studyPeriod === "daily" ? -1 : state.studyPeriod === "monthly" ? -12 : -120;
  state.studyDate = new Date(state.studyDate.getFullYear(), state.studyDate.getMonth() + offset, 1);
  renderStudy();
});
document.querySelector("#study-next").addEventListener("click", () => {
  const offset = state.studyPeriod === "daily" ? 1 : state.studyPeriod === "monthly" ? 12 : 120;
  state.studyDate = new Date(state.studyDate.getFullYear(), state.studyDate.getMonth() + offset, 1);
  renderStudy();
});

document.querySelector("#todo-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const task = String(form.get("task") || "").trim();
  if (!task) return;
  state.data.todos.push(createRecord({
    task,
    type: Object.hasOwn(TODO_TYPES, String(form.get("type") || "")) ? String(form.get("type")) : "other",
    scope: String(form.get("scope") || "").trim(),
    dueDate: String(form.get("dueDate") || ""),
    done: false,
  }));
  event.currentTarget.reset();
  persistAndRender();
});

document.addEventListener("submit", (event) => {
  const testForm = event.target.closest("[data-edit-test-form]");
  if (testForm) {
    event.preventDefault();
    const record = state.data.testResults.find((item) => item.id === testForm.dataset.recordId && !item.deletedAt);
    const form = new FormData(testForm);
    const exam = String(form.get("exam") || "").trim();
    const subject = String(form.get("subject") || "").trim();
    const score = Number(form.get("score"));
    const averageScoreValue = String(form.get("averageScore") || "").trim();
    const fullScoreValue = String(form.get("fullScore") || "").trim();
    const participantCountValue = String(form.get("participantCount") || "").trim();
    const rankValue = String(form.get("rank") || "").trim();
    const averageScore = averageScoreValue === "" ? null : Number(averageScoreValue);
    const fullScore = fullScoreValue === "" ? null : Number(fullScoreValue);
    const participantCount = participantCountValue === "" ? null : Number(participantCountValue);
    const rank = rankValue === "" ? null : Number(rankValue);
    if (
      !record ||
      !subject ||
      !Number.isInteger(score) ||
      score < 0 ||
      score > 100 ||
      (averageScore !== null && (!Number.isFinite(averageScore) || averageScore < 0 || averageScore > 1000)) ||
      (fullScore !== null && (!Number.isInteger(fullScore) || fullScore < 1 || fullScore > 1000)) ||
      (participantCount !== null && (!Number.isInteger(participantCount) || participantCount < 1 || participantCount > 100000)) ||
      (rank !== null && (!Number.isInteger(rank) || rank < 1 || rank > 100000)) ||
      (participantCount !== null && rank !== null && rank > participantCount)
    ) return;
    record.exam = exam;
    record.subject = subject;
    record.score = score;
    record.averageScore = averageScore;
    record.fullScore = fullScore;
    record.participantCount = participantCount;
    record.rank = rank;
    record.updatedAt = new Date().toISOString();
    state.editingTestId = null;
    persistAndRender();
    return;
  }

  const studyForm = event.target.closest("[data-edit-study-form]");
  if (studyForm) {
    event.preventDefault();
    const record = state.data.studyRecords.find((item) => item.id === studyForm.dataset.recordId && !item.deletedAt);
    const form = new FormData(studyForm);
    const date = String(form.get("date") || "");
    const subject = String(form.get("subject") || "").trim();
    const minutes = Number(form.get("minutes"));
    if (!record || !isValidDateKey(date) || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return;
    record.date = date;
    record.subject = subject;
    record.minutes = minutes;
    record.updatedAt = new Date().toISOString();
    state.editingStudyId = null;
    persistAndRender();
    return;
  }

  const formElement = event.target.closest("[data-edit-todo-form]");
  if (!formElement) return;
  event.preventDefault();
  const todo = state.data.todos.find((item) => item.id === formElement.dataset.todoId);
  if (!todo) return;
  const form = new FormData(formElement);
  const task = String(form.get("task") || "").trim();
  if (!task) return;
  todo.task = task;
  todo.type = Object.hasOwn(TODO_TYPES, String(form.get("type") || "")) ? String(form.get("type")) : "other";
  todo.scope = String(form.get("scope") || "").trim();
  todo.dueDate = String(form.get("dueDate") || "");
  todo.updatedAt = new Date().toISOString();
  state.editingTodoId = null;
  persistAndRender();
});

document.addEventListener("change", (event) => {
  const todoId = event.target.dataset.toggleTodo;
  if (!todoId) return;
  const todo = state.data.todos.find((item) => item.id === todoId);
  if (!todo) return;
  todo.done = event.target.checked;
  todo.updatedAt = new Date().toISOString();
  persistAndRender();
});

document.addEventListener("click", (event) => {
  const testId = event.target.closest("[data-delete-test]")?.dataset.deleteTest;
  const studyId = event.target.closest("[data-delete-study]")?.dataset.deleteStudy;
  const todoId = event.target.closest("[data-delete-todo]")?.dataset.deleteTodo;
  const editTestId = event.target.closest("[data-edit-test]")?.dataset.editTest;
  const cancelTestId = event.target.closest("[data-cancel-test-edit]")?.dataset.cancelTestEdit;
  const editStudyId = event.target.closest("[data-edit-study]")?.dataset.editStudy;
  const cancelStudyId = event.target.closest("[data-cancel-study-edit]")?.dataset.cancelStudyEdit;
  const editTodoId = event.target.closest("[data-edit-todo]")?.dataset.editTodo;
  const cancelTodoId = event.target.closest("[data-cancel-todo-edit]")?.dataset.cancelTodoEdit;
  if (editTestId) {
    state.editingTestId = editTestId;
    renderTests();
    return;
  }
  if (cancelTestId) {
    state.editingTestId = null;
    renderTests();
    return;
  }
  if (editStudyId) {
    state.editingStudyId = editStudyId;
    renderStudy();
    return;
  }
  if (cancelStudyId) {
    state.editingStudyId = null;
    renderStudy();
    return;
  }
  if (editTodoId) {
    state.editingTodoId = editTodoId;
    renderTodos();
    return;
  }
  if (cancelTodoId) {
    state.editingTodoId = null;
    renderTodos();
    return;
  }
  if (testId && window.confirm("この記録を削除しますか？")) markDeleted("testResults", testId);
  if (studyId && window.confirm("この勉強時間の記録を削除しますか？")) markDeleted("studyRecords", studyId);
  if (todoId && window.confirm("このタスクを削除しますか？")) markDeleted("todos", todoId);
});

document.querySelector("#calendar-previous").addEventListener("click", () => {
  state.month = new Date(state.month.getFullYear(), state.month.getMonth() - 1, 1);
  renderCalendar();
});
document.querySelector("#calendar-next").addEventListener("click", () => {
  state.month = new Date(state.month.getFullYear(), state.month.getMonth() + 1, 1);
  renderCalendar();
});

document.querySelector("#theme-select").addEventListener("change", (event) => {
  state.settings.theme = event.currentTarget.value;
  saveSettings();
  applyTheme();
  renderSettings();
});

document.querySelectorAll("[data-reminder-day]").forEach((checkbox) => {
  checkbox.addEventListener("change", () => {
    state.settings.notificationTiming = [...document.querySelectorAll("[data-reminder-day]:checked")]
      .map((input) => input.value)
      .sort((left, right) => Number(left) - Number(right));
    saveSettings();
    renderSettings();
    void checkDueReminders();
  });
});

document.querySelector("#notification-toggle").addEventListener("click", async () => {
  if (state.settings.notificationsEnabled) {
    state.settings.notificationsEnabled = false;
    state.notificationError = "";
    saveSettings();
    renderSettings();
    return;
  }

  if (!("Notification" in window)) {
    state.notificationError = "このブラウザーは通知に対応していません。";
    renderSettings();
    return;
  }

  try {
    const permission = Notification.permission === "granted"
      ? "granted"
      : await Notification.requestPermission();
    if (permission !== "granted") {
      state.notificationError = permission === "denied"
        ? "通知が許可されませんでした。ブラウザーのサイト設定から許可できます。"
        : "通知を有効にするには、ブラウザーの通知許可が必要です。";
      renderSettings();
      return;
    }

    state.settings.notificationsEnabled = true;
    state.notificationError = "";
    saveSettings();
    renderSettings();
    void checkDueReminders();
  } catch (error) {
    console.error("通知を有効にできませんでした。", error);
    state.notificationError = "通知の設定に失敗しました。ブラウザーの設定を確認してください。";
    renderSettings();
  }
});

document.querySelector("#export-tests").addEventListener("click", () => exportCsv("testResults"));
document.querySelector("#export-todos").addEventListener("click", () => exportCsv("todos"));
document.querySelector("#export-study").addEventListener("click", () => exportCsv("studyRecords"));
document.querySelector("#import-tests").addEventListener("change", (event) => {
  if (event.target.files[0]) importCsv(event.target.files[0], "testResults");
  event.target.value = "";
});
document.querySelector("#import-todos").addEventListener("change", (event) => {
  if (event.target.files[0]) importCsv(event.target.files[0], "todos");
  event.target.value = "";
});
document.querySelector("#import-study").addEventListener("change", (event) => {
  if (event.target.files[0]) importCsv(event.target.files[0], "studyRecords");
  event.target.value = "";
});

const installButton = document.querySelector("#install-app");
let installPrompt;
const isInstalled = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
installButton.hidden = Boolean(isInstalled);
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  installButton.hidden = false;
});
installButton.addEventListener("click", async () => {
  if (!installPrompt) {
    window.alert("ブラウザーのメニューから「ホーム画面に追加」を選んでください。");
    return;
  }
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  installButton.hidden = true;
});
window.addEventListener("appinstalled", () => {
  installButton.hidden = true;
});

function updateNetworkStatus() {
  const online = navigator.onLine;
  const status = document.querySelector("#network-status");
  status.textContent = online ? "オンライン" : "オフライン";
  status.classList.toggle("is-offline", !online);
}
window.addEventListener("online", updateNetworkStatus);
window.addEventListener("offline", updateNetworkStatus);
updateNetworkStatus();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((error) => {
      console.error("Service Workerを登録できませんでした。", error);
      state.notificationError = "通知の準備に失敗しました。ページを再読み込みしてください。";
      if (state.page === "settings") renderSettings();
    });
  });
}

applyTheme();
renderPage();
void checkDueReminders();
window.addEventListener("focus", () => void checkDueReminders());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void checkDueReminders();
});
window.setInterval(() => void checkDueReminders(), 60_000);
