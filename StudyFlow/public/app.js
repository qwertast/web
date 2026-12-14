let tasks = [];
let currentUser = null;
let selectedSubject = "";
let submittedSearchQuery = "";
function getGivenName(fullName = "") {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return parts.length > 1 ? parts[1] : parts[0] || "";
}
function escapeHtml(value = "") {
  return String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character],
  );
}
let subjectNames = [
  "Английский",
  "Биология",
  "История",
  "Литература",
  "Математика",
];
const grid = document.querySelector("#task-grid"),
  fmt = (d) =>
    new Date(d + "T12:00:00").toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "short",
    });
function render() {
  let q = submittedSearchQuery;
  let visible = tasks.filter((t) =>
    (t.title + t.subject).toLowerCase().includes(q),
  );
  if (selectedSubject)
    visible = visible.filter((task) => task.subject === selectedSubject);
  grid.innerHTML =
    visible
      .map(
        (t) =>
          `<article class="task"><div class="task-top"><span class="subject">${escapeHtml(t.subject)}</span><button class="task-menu" data-delete="${t.id}" title="Удалить задание" aria-label="Удалить задание"><img src="/delete-icon.png" alt=""></button></div><h3>${escapeHtml(t.title)}</h3><div class="tags"><span class="tag">${escapeHtml(t.tag || "Задание")}</span><span class="tag ${t.level === "Важно" ? "urgent" : t.level === "Скоро" ? "medium" : ""}">${escapeHtml(t.level || "В работе")}</span></div>${t.notes ? `<div class="task-note-preview">${escapeHtml(t.notes)}</div>` : ""}<button class="note-edit" data-note="${t.id}">${t.notes ? "Изменить заметку" : "＋ Добавить заметку"}</button><div class="task-foot"><span class="due">◷ &nbsp;Сдать ${fmt(t.due)}</span><button class="check ${t.done ? "done" : ""}" data-done="${t.id}" title="${t.done ? "Отменить выполнение" : "Отметить выполненным"}" aria-label="${t.done ? "Отменить выполнение" : "Отметить выполненным"}"></button></div></article>`,
      )
      .join("") ||
    (q && visible.length === 0
      ? '<div class="empty-state">Упс, такого задания не найдено..</div>'
      : tasks.length === 0
        ? document.querySelector("#main-view").dataset.view === "tasks"
          ? '<div class="empty-state"><h3>Сейчас заданий нет</h3><p>Когда добавишь задания, они появятся в этом списке.</p></div>'
          : '<div class="empty-state"><h3>Пока нет заданий</h3><p>Добавь первое задание — оно появится здесь и в календаре.</p><button class="primary" data-create-task>＋ Создать задание</button></div>'
        : '<div class="empty-state">По этому запросу заданий не найдено.</div>');
  const n = tasks.filter((t) => !t.done).length;
  document.querySelector("#active-stat").textContent = n;
  document.querySelector("#nav-count").textContent = n;
  document.querySelector("#completed-stat").textContent = tasks.filter(
    (task) => task.done,
  ).length;
  const nextTask = tasks
    .filter((task) => !task.done)
    .sort((a, b) =>
      `${a.due} ${a.time}`.localeCompare(`${b.due} ${b.time}`),
    )[0];
  document.querySelector("#next-deadline").textContent = nextTask
    ? fmt(nextTask.due)
    : "—";
  document.querySelector("#next-deadline-title").textContent = nextTask
    ? `${nextTask.title}${nextTask.time ? ` · ${nextTask.time}` : ""}`
    : "Пока нет заданий";
  document.querySelector("#task-count").textContent = visible.length;
  renderSubjects();
}
async function loadTasks() {
  const [taskResponse, subjectResponse] = await Promise.all([
    fetch("/api/tasks"),
    fetch("/api/subjects"),
  ]);
  if (!taskResponse.ok || !subjectResponse.ok)
    throw new Error("Не удалось загрузить учебный план.");
  tasks = (await taskResponse.json()).tasks;
  subjectNames = (await subjectResponse.json()).subjects;
  render();
  updateSubjectPicker();
  renderCalendar();
}
grid.addEventListener("click", async (e) => {
  if (e.target.closest("[data-create-task]")) {
    dlg.showModal();
    return;
  }
  const noteButton = e.target.closest("[data-note]");
  if (noteButton) {
    const task = tasks.find(
      (item) => item.id === Number(noteButton.dataset.note),
    );
    if (!task) return;
    document.querySelector("#notes-title").textContent = task.title;
    document.querySelector('#notes-form [name="notes"]').value =
      task.notes || "";
    document.querySelector("#notes-error").textContent = "";
    notesDialog.dataset.taskId = task.id;
    notesDialog.showModal();
    return;
  }
  const action = e.target.closest("[data-done], [data-delete]");
  if (!action) return;
  let id = Number(action.dataset.done || action.dataset.delete);
  if (!id) return;
  if (action.dataset.delete) {
    if (
      localStorage.getItem("studyflow-confirm-delete") !== "false" &&
      !window.confirm("Удалить это задание?")
    )
      return;
    await fetch(`/api/tasks/${id}`, { method: "DELETE" });
  } else {
    const task = tasks.find((item) => item.id === id);
    await fetch(`/api/tasks/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ done: !task.done }),
    });
  }
  await loadTasks();
});
function submitTaskSearch() {
  submittedSearchQuery = document
    .querySelector("#search")
    .value.trim()
    .toLocaleLowerCase("ru-RU");
  selectedSubject = "";
  document.querySelector('[data-page="Мои задания"]').click();
  render();
}
document
  .querySelector("#search-submit")
  .addEventListener("click", submitTaskSearch);
document.querySelector("#search").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    submitTaskSearch();
  }
});
let dlg = document.querySelector("#task-dialog");
const notesDialog = document.querySelector("#notes-dialog");
const notesForm = document.querySelector("#notes-form");
notesForm.querySelector(".close").onclick = () => notesDialog.close();
notesForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const notes = new FormData(notesForm).get("notes");
  const response = await fetch(`/api/tasks/${notesDialog.dataset.taskId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ notes }),
  });
  const result = await response.json();
  if (!response.ok) {
    document.querySelector("#notes-error").textContent = result.error;
    return;
  }
  notesDialog.close();
  await loadTasks();
});
const dueInput = document.querySelector('#task-form [name="due"]');
function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
dueInput.min = localToday();
const subjectPicker = document.querySelector("#subject-picker-toggle");
const subjectMenu = document.querySelector("#subject-picker-menu");
subjectPicker.onclick = () => {
  subjectMenu.hidden = !subjectMenu.hidden;
  subjectPicker.setAttribute("aria-expanded", String(!subjectMenu.hidden));
};
subjectMenu.addEventListener("click", (event) => {
  const option = event.target.closest("[data-subject-option]");
  if (!option) return;
  const value = option.dataset.subjectOption;
  document.querySelector('#task-form [name="subject"]').value = value;
  subjectPicker.innerHTML = `${value} <span>⌄</span>`;
  subjectMenu.hidden = true;
  subjectPicker.setAttribute("aria-expanded", "false");
});
document.querySelector(".close").onclick = () => dlg.close();
document.querySelector("#task-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  let f = new FormData(e.target);
  if (f.get("due") < localToday()) {
    dueInput.setCustomValidity("Выбери сегодняшний или будущий день.");
    dueInput.reportValidity();
    return;
  }
  dueInput.setCustomValidity("");
  const response = await fetch("/api/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: f.get("title"),
      subject: f.get("subject"),
      due: f.get("due"),
      time: f.get("time") || "",
      tag: "Новое",
      level: "В работе",
      done: false,
    }),
  });
  if (!response.ok) {
    const result = await response.json();
    dueInput.setCustomValidity(result.error);
    dueInput.reportValidity();
    return;
  }
  e.target.reset();
  document.querySelector('#task-form [name="subject"]').value = "Биология";
  subjectPicker.innerHTML = "Биология <span>⌄</span>";
  dlg.close();
  await loadTasks();
});
dueInput.addEventListener("input", () => dueInput.setCustomValidity(""));
document.querySelectorAll(".nav").forEach((b) =>
  b.addEventListener("click", () => {
    document
      .querySelectorAll(".nav")
      .forEach((n) => n.classList.remove("active"));
    b.classList.add("active");
    let p = b.dataset.page;
    if (p) {
      document.querySelector("#crumb").textContent = p;
      document.querySelector("#page-title").innerHTML =
        p === "Главная"
          ? `Доброе утро, ${getGivenName(currentUser?.name)} <span>✳</span>`
          : p + " <span>✳</span>";
      document.querySelector("#main-view").dataset.view =
        p === "Мои задания"
          ? "tasks"
          : p === "Календарь"
            ? "calendar"
            : p === "Предметы"
              ? "subjects"
              : p === "Настройки"
                ? "settings"
                : "home";
      selectedSubject = "";
      document.querySelector("#task-title").innerHTML =
        (p === "Мои задания" ? "Все задания " : "В фокусе ") +
        '<span class="count-pill" id="task-count">' +
        String(tasks.length) +
        "</span>";
      document.querySelector("#task-subtitle").textContent =
        p === "Мои задания" && submittedSearchQuery
          ? `Результаты поиска: «${document.querySelector("#search").value.trim()}»`
          : p === "Мои задания"
            ? "Полный список твоих учебных заданий"
            : "Задания, которые ждут твоего внимания";
      renderCalendar();
      if (p === "Предметы") renderSubjects();
    }
  }),
);
document.querySelectorAll(".brand").forEach((brand) => {
  brand.addEventListener("click", (event) => {
    event.preventDefault();
    document.querySelector('[data-page="Главная"]').click();
  });
});
document
  .querySelectorAll("[data-goto]")
  .forEach(
    (b) =>
      (b.onclick = () =>
        document.querySelector(`[data-page="${b.dataset.goto}"]`).click()),
  );
let labels = ["ПН", "ВТ", "СР", "ЧТ", "ПТ", "СБ", "ВС"];
document.querySelector("#today-label").textContent = new Intl.DateTimeFormat(
  "ru-RU",
  { weekday: "long", day: "numeric", month: "long" },
)
  .format(new Date())
  .toUpperCase();
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    document.querySelector("#search").focus();
  }
});
// Account and task data are loaded from the SQLite-backed server API.

const calendarState = {
  weekStart: startOfWeek(new Date()),
  month: new Date(),
  selected: new Date(),
};
const dateKey = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
function startOfWeek(date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}
function renderCalendar() {
  if (!document.querySelector("#calendar-view")) return;
  const month = calendarState.month;
  document.querySelector("#month-label").textContent = new Intl.DateTimeFormat(
    "ru-RU",
    { month: "long", year: "numeric" },
  ).format(month);
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const gridStart = startOfWeek(first);
  const mini = [];
  for (let i = 0; i < 42; i++) {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + i);
    const hasTask = tasks.some(
      (task) => task.due === dateKey(date) && !task.done,
    );
    mini.push(
      `<button class="mini-day ${date.getMonth() !== month.getMonth() ? "outside" : ""} ${dateKey(date) === dateKey(new Date()) ? "is-today" : ""} ${dateKey(date) === dateKey(calendarState.selected) ? "selected" : ""}" data-date="${dateKey(date)}">${date.getDate()}${hasTask ? "<i></i>" : ""}</button>`,
    );
  }
  document.querySelector("#mini-grid").innerHTML =
    ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]
      .map((day) => `<span class="mini-weekday">${day}</span>`)
      .join("") + mini.join("");
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(calendarState.weekStart);
    date.setDate(date.getDate() + index);
    return date;
  });
  document.querySelector("#week-label").textContent =
    `${days[0].getDate()} – ${days[6].getDate()} ${new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric" }).format(days[6])}`;
  document.querySelector("#calendar-days").innerHTML =
    `<div></div>` +
    days
      .map(
        (date) =>
          `<div class="calendar-dayhead ${dateKey(date) === dateKey(new Date()) ? "is-today" : ""}"><small>${new Intl.DateTimeFormat("ru-RU", { weekday: "short" }).format(date)}</small><b>${date.getDate()}</b><div class="deadline-pills">${tasks
            .filter(
              (task) => task.due === dateKey(date) && !task.done && !task.time,
            )
            .map((task) => `<span title="${task.title}">${task.title}</span>`)
            .join("")}</div></div>`,
      )
      .join("");
  document.querySelector("#calendar-hours").innerHTML = Array.from(
    { length: 15 },
    (_, index) =>
      `<div class="hour-label">${String(index + 7).padStart(2, "0")}:00</div>${days.map(() => '<div class="hour-cell"></div>').join("")}`,
  ).join("");
  tasks
    .filter(
      (task) =>
        !task.done &&
        task.time &&
        task.due >= dateKey(days[0]) &&
        task.due <= dateKey(days[6]),
    )
    .forEach((task) => {
      const dayIndex = days.findIndex((date) => dateKey(date) === task.due);
      const [hour, minute] = task.time.split(":").map(Number);
      if (dayIndex < 0 || hour < 7 || hour >= 22) return;
      const cell =
        document.querySelectorAll(".hour-cell")[(hour - 7) * 7 + dayIndex];
      const event = document.createElement("article");
      event.className = "calendar-event";
      event.style.top = `${(minute / 60) * 44}px`;
      event.innerHTML = `<b>${task.title}</b><span>${task.time}</span>`;
      cell.append(event);
    });
  const upcoming = tasks
    .filter(
      (task) =>
        !task.done &&
        task.due >= dateKey(calendarState.weekStart) &&
        task.due <= dateKey(days[6]),
    )
    .sort((a, b) => a.due.localeCompare(b.due));
  document.querySelector("#upcoming-list").innerHTML = upcoming.length
    ? upcoming
        .map(
          (task) =>
            `<div class="upcoming-task"><time>${fmt(task.due)}</time><span>${task.title}</span></div>`,
        )
        .join("")
    : '<p class="empty-upcoming">На этой неделе дедлайнов нет</p>';
}
document.querySelector("#mini-grid").addEventListener("click", (event) => {
  const button = event.target.closest("[data-date]");
  if (!button) return;
  calendarState.selected = new Date(`${button.dataset.date}T12:00:00`);
  calendarState.month = new Date(
    calendarState.selected.getFullYear(),
    calendarState.selected.getMonth(),
    1,
  );
  calendarState.weekStart = startOfWeek(calendarState.selected);
  renderCalendar();
});
document.querySelector("#month-prev").onclick = () => {
  calendarState.month.setMonth(calendarState.month.getMonth() - 1);
  renderCalendar();
};
document.querySelector("#month-next").onclick = () => {
  calendarState.month.setMonth(calendarState.month.getMonth() + 1);
  renderCalendar();
};
document.querySelector("#week-prev").onclick = () => {
  calendarState.weekStart.setDate(calendarState.weekStart.getDate() - 7);
  calendarState.selected = new Date(calendarState.weekStart);
  calendarState.month = new Date(
    calendarState.selected.getFullYear(),
    calendarState.selected.getMonth(),
    1,
  );
  renderCalendar();
};
document.querySelector("#week-next").onclick = () => {
  calendarState.weekStart.setDate(calendarState.weekStart.getDate() + 7);
  calendarState.selected = new Date(calendarState.weekStart);
  calendarState.month = new Date(
    calendarState.selected.getFullYear(),
    calendarState.selected.getMonth(),
    1,
  );
  renderCalendar();
};
document.querySelector("#calendar-today").onclick = () => {
  calendarState.selected = new Date();
  calendarState.weekStart = startOfWeek(calendarState.selected);
  calendarState.month = new Date(
    calendarState.selected.getFullYear(),
    calendarState.selected.getMonth(),
    1,
  );
  renderCalendar();
};
document.querySelector("#calendar-add").onclick = () => dlg.showModal();
renderCalendar();

function renderSubjects() {
  const subjects = [
    ...new Set([...subjectNames, ...tasks.map((task) => task.subject)]),
  ].sort((a, b) => a.localeCompare(b, "ru"));
  document.querySelector("#subjects-grid").innerHTML = subjects.length
    ? subjects
        .map((subject) => {
          const subjectTasks = tasks.filter((task) => task.subject === subject);
          const activeCount = subjectTasks.filter((task) => !task.done).length;
          return `<button class="subject-card" data-subject="${subject}"><span class="subject-card-icon"><img src="/icon-subject-card.png" alt="" /></span><strong>${subject}</strong><span>${subjectTasks.length} ${subjectTasks.length === 1 ? "задание" : "заданий"}</span><small>${activeCount ? `${activeCount} активных` : subjectTasks.length ? "Все выполнены" : "0 активных"}</small><b>Открыть задания →</b></button>`;
        })
        .join("")
    : '<div class="empty-state"><h3>Пока нет предметов</h3><p>Предмет появится здесь, когда ты добавишь задание.</p><button class="primary" data-create-task>＋ Создать задание</button></div>';
}
function updateSubjectPicker() {
  const menu = document.querySelector("#subject-picker-menu");
  if (!menu) return;
  menu.innerHTML = subjectNames
    .map(
      (name) =>
        `<button type="button" data-subject-option="${name}">${name}</button>`,
    )
    .join("");
  const selected = document.querySelector('#task-form [name="subject"]').value;
  if (!subjectNames.includes(selected)) {
    document.querySelector('#task-form [name="subject"]').value =
      subjectNames[0] || "";
    subjectPicker.innerHTML = `${subjectNames[0] || "Выбери предмет"} <span>⌄</span>`;
  }
}
document.querySelector("#subjects-grid").addEventListener("click", (event) => {
  if (event.target.closest("[data-create-task]")) {
    dlg.showModal();
    return;
  }
  const card = event.target.closest("[data-subject]");
  if (!card) return;
  selectedSubject = card.dataset.subject;
  document.querySelector("#main-view").dataset.view = "subject-tasks";
  document.querySelector("#subjects-title").textContent = selectedSubject;
  document.querySelector("#subjects-description").textContent =
    "Задания по выбранному предмету";
  document.querySelector("#subjects-back").hidden = false;
  document.querySelector("#task-heading").hidden = false;
  document.querySelector("#task-title").textContent = selectedSubject;
  document.querySelector("#task-subtitle").textContent =
    "Все задания по этому предмету";
  render();
});
document.querySelector("#subjects-back").onclick = () => {
  selectedSubject = "";
  document.querySelector("#main-view").dataset.view = "subjects";
  document.querySelector("#subjects-title").textContent = "Мои предметы";
  document.querySelector("#subjects-description").textContent =
    "Предметы из твоих заданий";
  document.querySelector("#subjects-back").hidden = true;
};
const subjectDialog = document.querySelector("#subject-dialog");
const subjectForm = document.querySelector("#subject-form");
document.querySelector("#add-subject").onclick = () =>
  subjectDialog.showModal();
document.querySelector("#tasks-add").onclick = () => dlg.showModal();
subjectForm.querySelector(".close").onclick = () => subjectDialog.close();
subjectForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(subjectForm);
  const response = await fetch("/api/subjects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: formData.get("name") }),
  });
  const result = await response.json();
  if (!response.ok) {
    document.querySelector("#subject-error").textContent = result.error;
    return;
  }
  subjectForm.reset();
  document.querySelector("#subject-error").textContent = "";
  subjectDialog.close();
  await loadTasks();
});

let registerMode = false;
const authForm = document.querySelector("#auth-form");
const authError = document.querySelector("#auth-error");
function setAuthMode(register) {
  registerMode = register;
  document.querySelector("#auth-title").textContent = register
    ? "Создать аккаунт"
    : "С возвращением";
  document.querySelector("#auth-description").textContent = register
    ? "Зарегистрируйся, чтобы сохранить свой учебный план."
    : "Войди, чтобы продолжить планировать учёбу.";
  document.querySelector("#auth-name-wrap").hidden = !register;
  document
    .querySelectorAll("#auth-name-wrap input")
    .forEach(
      (input) => (input.required = register && input.name !== "patronymic"),
    );
  document.querySelector('#auth-form [name="password"]').autocomplete = register
    ? "new-password"
    : "current-password";
  document.querySelector("#auth-submit").textContent = register
    ? "Зарегистрироваться"
    : "Войти";
  document.querySelector("#auth-switch").textContent = register
    ? "Уже есть аккаунт? Войти"
    : "Нет аккаунта? Зарегистрироваться";
  authError.textContent = "";
}
document.querySelector("#auth-switch").onclick = () =>
  setAuthMode(!registerMode);
authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  authError.textContent = "";
  const form = new FormData(authForm);
  try {
    const response = await fetch(
      registerMode ? "/api/register" : "/api/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: [
            form.get("surname"),
            form.get("givenName"),
            form.get("patronymic"),
          ]
            .filter(Boolean)
            .join(" "),
          email: form.get("email"),
          password: form.get("password"),
        }),
      },
    );
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Не удалось войти.");
    currentUser = result.user;
    await openStudyFlow();
  } catch (error) {
    authError.textContent = error.message;
  }
});
async function openStudyFlow() {
  document.querySelector("#auth-screen").hidden = true;
  document.querySelector(".app").hidden = false;
  document.querySelector(".profile b").textContent = currentUser.name;
  const firstName = getGivenName(currentUser.name);
  const initial = firstName.slice(0, 1).toLocaleUpperCase("ru-RU");
  document.querySelector("#account-toggle").textContent = initial;
  document.querySelector("#account-menu-user").textContent = currentUser.name;
  document.querySelector("#page-title").innerHTML =
    `Доброе утро, ${firstName} <span>✳</span>`;
  const encouragements = [
    "Начни с малого — и дело сдвинется.",
    "Каждый шаг приближает к цели.",
    "Ты справишься со всем по плану.",
    "Сегодня — хороший день для старта.",
    "Твой прогресс складывается из усилий.",
    "Сосредоточься на одном важном деле.",
    "Регулярность сильнее спешки.",
    "Ты уже продвинулся дальше, чем вчера.",
    "Большие цели начинаются с одного шага.",
    "Продолжай в своём темпе — это работает.",
    "Любопытство помогает учиться легче.",
    "Ошибки — часть пути к пониманию.",
    "Выдели время на то, что важно тебе.",
    "Понемногу — тоже значит вперёд.",
    "Сегодняшние старания помогут завтра.",
  ];
  const previous = Number(localStorage.getItem("studyflow-motivation-index"));
  let next = Math.floor(Math.random() * encouragements.length);
  if (encouragements.length > 1 && next === previous) {
    next =
      (next + 1 + Math.floor(Math.random() * (encouragements.length - 1))) %
      encouragements.length;
  }
  localStorage.setItem("studyflow-motivation-index", String(next));
  document.querySelector("#motivation-text").textContent = encouragements[next];
  await loadTasks();
}
const accountMenu = document.querySelector("#account-menu");
const accountToggle = document.querySelector("#account-toggle");
accountToggle.addEventListener("click", () => {
  accountMenu.hidden = !accountMenu.hidden;
  accountToggle.setAttribute("aria-expanded", String(!accountMenu.hidden));
});
document.querySelector("#account-settings").onclick = () => {
  accountMenu.hidden = true;
  accountToggle.setAttribute("aria-expanded", "false");
  document.querySelector('[data-page="Настройки"]').click();
};
document.addEventListener("click", (event) => {
  if (!event.target.closest(".account-menu-wrap")) {
    accountMenu.hidden = true;
    accountToggle.setAttribute("aria-expanded", "false");
  }
});
document.querySelector("#logout").onclick = async () => {
  await fetch("/api/logout", { method: "POST" });
  document.querySelector(".app").hidden = true;
  document.querySelector("#auth-screen").hidden = false;
  authForm.reset();
  accountMenu.hidden = true;
};
const darkThemeSetting = document.querySelector("#dark-theme-setting");
const confirmDeleteSetting = document.querySelector("#confirm-delete-setting");
function applyTheme(isDark) {
  document.documentElement.dataset.theme = isDark ? "dark" : "light";
  localStorage.setItem("studyflow-theme", isDark ? "dark" : "light");
}
darkThemeSetting.checked = localStorage.getItem("studyflow-theme") === "dark";
applyTheme(darkThemeSetting.checked);
darkThemeSetting.addEventListener("change", () =>
  applyTheme(darkThemeSetting.checked),
);
confirmDeleteSetting.checked =
  localStorage.getItem("studyflow-confirm-delete") !== "false";
confirmDeleteSetting.addEventListener("change", () => {
  localStorage.setItem(
    "studyflow-confirm-delete",
    String(confirmDeleteSetting.checked),
  );
});
document.querySelector("#export-tasks").addEventListener("click", () => {
  if (!tasks.length) {
    window.alert("Пока нечего экспортировать: список заданий пуст.");
    return;
  }
  const columns = ["Название", "Предмет", "Срок", "Время", "Статус", "Метка"];
  const csvEscape = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const lines = [
    columns.map(csvEscape).join(";"),
    ...tasks.map((task) =>
      [
        task.title,
        task.subject,
        task.due,
        task.time,
        task.done ? "Выполнено" : "Активно",
        task.tag,
      ]
        .map(csvEscape)
        .join(";"),
    ),
  ];
  const file = new Blob(["\uFEFF", lines.join("\r\n")], {
    type: "text/csv;charset=utf-8",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "studyflow-tasks.csv";
  link.click();
  URL.revokeObjectURL(link.href);
});
document.querySelector(".app").hidden = true;
fetch("/api/me")
  .then((response) => response.json())
  .then(async ({ user }) => {
    if (user) {
      currentUser = user;
      await openStudyFlow();
    }
  })
  .catch(() => {
    authError.textContent = "Не удалось связаться с сервером.";
  });
