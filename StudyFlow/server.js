const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { DatabaseSync } = require("node:sqlite");

const root = path.join(__dirname, "public");
const database = new DatabaseSync(path.join(__dirname, "studyflow.sqlite"));
database.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    subject TEXT NOT NULL,
    due TEXT NOT NULL,
    time TEXT NOT NULL DEFAULT '',
    tag TEXT NOT NULL DEFAULT 'Задание',
    level TEXT NOT NULL DEFAULT 'В работе',
    done INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS subjects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE,
    UNIQUE(user_id, name)
  );
`);
const taskColumns = database.prepare("PRAGMA table_info(tasks)").all();
if (!taskColumns.some((column) => column.name === "notes")) {
  database.exec("ALTER TABLE tasks ADD COLUMN notes TEXT NOT NULL DEFAULT ''");
}

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
};
const defaultSubjects = [
  "Биология",
  "Математика",
  "Литература",
  "Английский",
  "История",
];
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
function todayInStudyTimezone() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Yekaterinburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
const passwordHash = (
  password,
  salt = crypto.randomBytes(16).toString("hex"),
) => ({
  salt,
  digest: crypto.scryptSync(password, salt, 64).toString("hex"),
});
function sendJson(res, status, data, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    ...headers,
  });
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) req.destroy();
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(new Error("Некорректный JSON"));
      }
    });
    req.on("error", reject);
  });
}
function getUser(req) {
  const cookies = Object.fromEntries(
    (req.headers.cookie || "").split(";").map((item) => item.trim().split("=")),
  );
  const token = cookies.studyflow_session;
  if (!token) return null;
  database.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());
  return (
    database
      .prepare(
        `SELECT users.id, users.name, users.email FROM sessions
    JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at >= ?`,
      )
      .get(hash(token), Date.now()) || null
  );
}
function startSession(user, res) {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = Date.now() + 14 * 24 * 60 * 60 * 1000;
  database
    .prepare(
      "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
    )
    .run(hash(token), user.id, expiresAt);
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `studyflow_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600${secure}`,
  );
}
async function handleApi(req, res, url) {
  try {
    if (req.method === "POST" && url.pathname === "/api/register") {
      const { name, email, password } = await readBody(req);
      if (
        !name?.trim() ||
        !/^\S+@\S+\.\S+$/.test(email || "") ||
        (password || "").length < 8
      ) {
        return sendJson(res, 400, {
          error: "Укажите имя, корректную почту и пароль не короче 8 символов.",
        });
      }
      const credentials = passwordHash(password);
      let result;
      try {
        result = database
          .prepare(
            "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)",
          )
          .run(
            name.trim().slice(0, 60),
            email.trim().toLowerCase(),
            `${credentials.salt}:${credentials.digest}`,
          );
      } catch (error) {
        if (error.code === "ERR_SQLITE_CONSTRAINT_UNIQUE")
          return sendJson(res, 409, {
            error: "Аккаунт с такой почтой уже существует.",
          });
        throw error;
      }
      const user = {
        id: Number(result.lastInsertRowid),
        name: name.trim(),
        email: email.trim().toLowerCase(),
      };
      startSession(user, res);
      return sendJson(res, 201, { user });
    }
    if (req.method === "POST" && url.pathname === "/api/login") {
      const { email, password } = await readBody(req);
      const user = database
        .prepare("SELECT * FROM users WHERE email = ?")
        .get((email || "").trim().toLowerCase());
      if (!user)
        return sendJson(res, 401, { error: "Почта или пароль неверны." });
      const [salt, saved] = user.password_hash.split(":");
      const supplied = Buffer.from(
        passwordHash(password || "", salt).digest,
        "hex",
      );
      if (!crypto.timingSafeEqual(supplied, Buffer.from(saved, "hex")))
        return sendJson(res, 401, { error: "Почта или пароль неверны." });
      const safeUser = { id: user.id, name: user.name, email: user.email };
      startSession(safeUser, res);
      return sendJson(res, 200, { user: safeUser });
    }
    if (req.method === "POST" && url.pathname === "/api/logout") {
      const user = getUser(req);
      const token = (req.headers.cookie || "")
        .split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith("studyflow_session="))
        ?.split("=")[1];
      if (token)
        database
          .prepare("DELETE FROM sessions WHERE token_hash = ?")
          .run(hash(token));
      return sendJson(
        res,
        200,
        { ok: true },
        {
          "Set-Cookie":
            "studyflow_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
        },
      );
    }
    const user = getUser(req);
    if (req.method === "GET" && url.pathname === "/api/me")
      return sendJson(res, 200, {
        user: user ? { id: user.id, name: user.name, email: user.email } : null,
      });
    if (!user) return sendJson(res, 401, { error: "Войдите в аккаунт." });
    if (req.method === "GET" && url.pathname === "/api/subjects") {
      const savedSubjects = database
        .prepare(
          "SELECT name FROM subjects WHERE user_id = ? ORDER BY name COLLATE NOCASE",
        )
        .all(user.id)
        .map((row) => row.name);
      const subjects = [
        ...new Set([...defaultSubjects, ...savedSubjects]),
      ].sort((a, b) => a.localeCompare(b, "ru"));
      return sendJson(res, 200, { subjects });
    }
    if (req.method === "POST" && url.pathname === "/api/subjects") {
      const { name } = await readBody(req);
      const subjectName = (name || "").trim();
      if (!subjectName || subjectName.length > 60) {
        return sendJson(res, 400, {
          error: "Название предмета должно содержать от 1 до 60 символов.",
        });
      }
      try {
        database
          .prepare("INSERT INTO subjects (user_id, name) VALUES (?, ?)")
          .run(user.id, subjectName);
      } catch (error) {
        if (error.code === "ERR_SQLITE_CONSTRAINT_UNIQUE") {
          return sendJson(res, 409, {
            error: "Такой предмет уже есть в списке.",
          });
        }
        throw error;
      }
      return sendJson(res, 201, { name: subjectName });
    }
    if (req.method === "GET" && url.pathname === "/api/tasks") {
      const tasks = database
        .prepare(
          "SELECT id, title, subject, due, time, tag, level, done, notes FROM tasks WHERE user_id = ? ORDER BY due, time, id",
        )
        .all(user.id);
      return sendJson(res, 200, {
        tasks: tasks.map((task) => ({ ...task, done: Boolean(task.done) })),
      });
    }
    if (req.method === "POST" && url.pathname === "/api/tasks") {
      const task = await readBody(req);
      const isPastDate = task.due < todayInStudyTimezone();
      if (
        !task.title?.trim() ||
        !task.subject ||
        !/^\d{4}-\d{2}-\d{2}$/.test(task.due || "") ||
        isPastDate
      )
        return sendJson(res, 400, {
          error: isPastDate
            ? "Срок задания должен быть сегодня или позже."
            : "Проверьте название, предмет и срок задания.",
        });
      const result = database
        .prepare(
          "INSERT INTO tasks (user_id, title, subject, due, time, tag, level, done) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          user.id,
          task.title.trim(),
          task.subject,
          task.due,
          task.time || "",
          task.tag || "Новое",
          task.level || "В работе",
          task.done ? 1 : 0,
        );
      return sendJson(res, 201, { id: Number(result.lastInsertRowid) });
    }
    const taskMatch = url.pathname.match(/^\/api\/tasks\/(\d+)$/);
    if (taskMatch && req.method === "PATCH") {
      const updates = await readBody(req);
      if (Object.hasOwn(updates, "notes")) {
        const notes = String(updates.notes || "").trim();
        if (notes.length > 2000) {
          return sendJson(res, 400, {
            error: "Заметка не должна превышать 2000 символов.",
          });
        }
        const result = database
          .prepare("UPDATE tasks SET notes = ? WHERE id = ? AND user_id = ?")
          .run(notes, Number(taskMatch[1]), user.id);
        return sendJson(res, result.changes ? 200 : 404, {
          ok: Boolean(result.changes),
        });
      }
      const { done } = updates;
      const result = database
        .prepare("UPDATE tasks SET done = ? WHERE id = ? AND user_id = ?")
        .run(done ? 1 : 0, Number(taskMatch[1]), user.id);
      return sendJson(res, result.changes ? 200 : 404, {
        ok: Boolean(result.changes),
      });
    }
    if (taskMatch && req.method === "DELETE") {
      const result = database
        .prepare("DELETE FROM tasks WHERE id = ? AND user_id = ?")
        .run(Number(taskMatch[1]), user.id);
      return sendJson(res, result.changes ? 200 : 404, {
        ok: Boolean(result.changes),
      });
    }
    return sendJson(res, 404, { error: "Маршрут не найден." });
  } catch (error) {
    console.error(error);
    return sendJson(res, 500, { error: "Внутренняя ошибка сервера." });
  }
}
http
  .createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) return handleApi(req, res, url);
    const requested = decodeURIComponent(url.pathname);
    const file = path.resolve(
      root,
      requested === "/" ? "index.html" : `.${requested}`,
    );
    if (
      !file.startsWith(`${root}${path.sep}`) &&
      file !== path.join(root, "index.html")
    )
      return res.writeHead(403).end();
    fs.readFile(file, (error, data) => {
      if (error) return res.writeHead(404).end("Not found");
      res.writeHead(200, {
        "Content-Type": mime[path.extname(file)] || "application/octet-stream",
      });
      res.end(data);
    });
  })
  .listen(process.env.PORT || 3000, () =>
    console.log(`StudyFlow: http://localhost:${process.env.PORT || 3000}`),
  );
